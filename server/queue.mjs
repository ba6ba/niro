import { randomUUID } from 'node:crypto';
import { annotationRevision, canSendNote } from './annotations.mjs';
import { detectBreakpoints } from './breakpoints.mjs';
import { instruction, noteBody } from './agents/prompt.mjs';
import { locate } from './agents/locate.mjs';
import { runAgent } from './agents/index.mjs';
import { applySnapshot, createWorkspace, snapshot } from './snapshots.mjs';

export const jobTimeout = 15 * 60_000;
const maxWait = 120;

/**
 * @param {string} root
 * @param {object} store
 * @param {object} config  Includes canRun, agent, and mcpServer for MCP-driven agents.
 * @param {Function} broadcast
 * @param {{runAgent?: Function}} [hooks]  Test override for the agent runner.
 */
export async function createQueue(root, store, config, broadcast, hooks = {}) {
  const run = hooks.runAgent ?? runAgent;
  let processing = false;
  let workingNote = null;
  let job = null;
  let waiters = [];
  let mcpTail = Promise.resolve();
  let started = false;

  const pending = new Set(['queued', 'running']);
  async function update(mutator) {
    const result = await store.update(mutator);
    broadcast();
    return result;
  }

  if (store.read().batches.some(batch => pending.has(batch.status))) {
    await update(state => {
      for (const batch of state.batches.filter(batch => pending.has(batch.status))) batch.status = 'interrupted';
      for (const note of state.notes.filter(note => pending.has(note.status))) {
        note.status = 'failed';
        note.summary = 'The bridge stopped during this run.';
      }
    });
  }

  async function mark(id, status, summary, batchId) {
    await update(state => {
      Object.assign(state.notes.find(note => note.id === id), { status, summary: String(summary || '').slice(0, 500), batchId });
    });
  }

  /** The one active job that MCP clients (a harness, or Claude Code run by Niro) work on. */
  function openJob(task, workspace, note) {
    let resolve, reject;
    const done = new Promise((res, rej) => { resolve = res; reject = rej; });
    const id = randomUUID();
    const timer = setTimeout(() => close(new Error('The agent did not finish this note within 15 minutes.')), jobTimeout);
    function close(error, result) {
      if (job?.id !== id) return;
      clearTimeout(timer);
      job = null;
      if (error) reject(error);
      else resolve(result);
    }
    job = { id, note, prompt: task.system + '\n\n' + task.prompt, workspace, toolCalls: 0, finish: result => close(null, { ...result, toolCalls: job.toolCalls }) };
    for (const wake of waiters) wake();
    waiters = [];
    return { id, done, cancel: () => close(new Error('The job was cancelled.')) };
  }

  function waitForJob(seconds) {
    if (job || !seconds) return Promise.resolve();
    return new Promise(resolve => {
      const timer = setTimeout(() => { waiters = waiters.filter(item => item !== wake); resolve(); }, seconds * 1000);
      const wake = () => { clearTimeout(timer); resolve(); };
      waiters.push(wake);
    });
  }

  async function runNote(note, workspace, breakpoints) {
    const snippets = await locate(note, workspace);
    let image;
    if (note.shot && config.vision) {
      const bytes = await store.shot(note.shot);
      image = 'data:image/' + (note.shot.endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + bytes.toString('base64');
    }
    const task = { system: instruction, prompt: noteBody(note, breakpoints, snippets), image };
    if (config.agent === 'mcp') {
      const { toolCalls, ...result } = await openJob(task, workspace, note).done;
      return { ...result, usage: { toolCalls } };
    }
    return run(config, task, workspace, {
      openJob: (jobTask, jobWorkspace) => openJob(jobTask, jobWorkspace, note),
      mcpServer: config.mcpServer
    });
  }

  async function finishBatch(batch) {
    const results = new Map();
    let files = [];
    try {
      const workspace = createWorkspace(root);
      const breakpoints = await detectBreakpoints(workspace);
      for (const id of batch.ids) {
        const note = store.read().notes.find(item => item.id === id);
        // Notes with no target and no surface under the pin carry nothing to act on.
        if (!note.targets.length && !note.surface) {
          results.set(id, { status: 'skipped', summary: 'Not enough context' });
          continue;
        }
        const savepoint = workspace.savepoint();
        try {
          workingNote = id;
          await mark(id, 'running', '', batch.id);
          const before = await workspace.changes();
          const result = await runNote(note, workspace, breakpoints);
          const after = await workspace.changes();
          const changed = before.length !== after.length || before.some((entry, index) => {
            return after[index]?.name !== entry.name || !after[index].after.equals(entry.after);
          });
          if (result.status === 'applied' && changed) {
            results.set(id, { status: 'applied', summary: result.summary || 'Updated source', usage: result.usage });
          } else {
            workspace.discard(savepoint);
            results.set(id, { status: 'skipped', summary: 'Not enough context', usage: result.usage });
          }
        } catch (error) {
          workspace.discard(savepoint);
          results.set(id, { status: 'failed', summary: error.message });
        } finally {
          workingNote = null;
          broadcast();
        }
      }
      const changes = await workspace.changes();
      if (changes.length) {
        files = snapshot(root, batch.id, changes);
        await update(state => { state.batches.find(item => item.id === batch.id).files = files; });
        await applySnapshot(root, files, 'apply');
      }
    } catch (error) {
      if (!error.partial) files = [];
      for (const id of batch.ids) {
        if (results.get(id)?.status !== 'skipped') results.set(id, { status: 'failed', summary: error.message });
      }
    }
    await update(state => {
      const current = state.batches.find(item => item.id === batch.id);
      current.files = files;
      current.status = [...results.values()].some(result => result.status === 'failed') ? 'failed' : 'finished';
      for (const note of state.notes.filter(note => results.has(note.id))) {
        const { status, summary, usage } = results.get(note.id);
        Object.assign(note, { status, summary: String(summary).slice(0, 500), batchId: batch.id });
        if (usage && Object.values(usage).some(Boolean)) note.usage = usage;
        else delete note.usage;
      }
    });
  }

  async function drain() {
    if (processing) return;
    processing = true;
    try {
      let batch;
      while ((batch = store.read().batches.find(item => item.status === 'queued'))) {
        await update(state => { state.batches.find(item => item.id === batch.id).status = 'running'; });
        await finishBatch(batch);
      }
    } catch (error) {
      console.error('Niro queue:', error.message);
    } finally {
      processing = false;
    }
  }

  return {
    isWorking: id => workingNote === id,
    async send(page, approved) {
      if (!config.canRun) throw new Error('Start Niro in a Git project with an agent to send notes.');
      const id = randomUUID();
      const count = await update(state => {
        if (page === null && state.batches.some(batch => pending.has(batch.status))) {
          throw new Error('Wait for the current batch before sending all pending annotations.');
        }
        let notes = state.notes.filter(note => (page === null || note.page === page) && canSendNote(note));
        if (page === null) {
          if (!Array.isArray(approved) || !approved.length) throw new Error('Review and approve the pending annotations first.');
          const revisions = new Map(approved.map(item => [item?.id, item?.revision]));
          notes = notes.filter(note => revisions.get(note.id) === annotationRevision(note));
          if (notes.length !== approved.length) throw new Error('Pending annotations changed. Review and approve them again.');
        }
        if (!notes.length) throw new Error('There are no notes ready to send.');
        for (const note of notes) Object.assign(note, { status: 'queued', batchId: id, summary: '' });
        state.batches.push({ id, status: 'queued', ids: notes.map(note => note.id), files: [] });
        return notes.length;
      });
      void drain();
      return count;
    },
    async undo() {
      if (processing || started) throw new Error('Wait for the current batch to finish.');
      started = true;
      try {
        await update(async state => {
          if (state.batches.some(batch => pending.has(batch.status))) throw new Error('Wait for the current batch to finish.');
          const batch = state.batches.findLast(item => item.status !== 'undone' && item.files.length);
          if (!batch) throw new Error('There are no changes to undo.');
          await applySnapshot(root, batch.files, 'undo');
          batch.status = 'undone';
          for (const note of state.notes.filter(note => note.batchId === batch.id && note.status === 'applied')) {
            delete note.review;
            Object.assign(note, { status: 'undone', summary: 'Source restored' });
          }
        });
      } finally {
        started = false;
      }
    },
    async mcp(action, args) {
      if (action === 'next') {
        const seconds = Number.isSafeInteger(args.wait) ? Math.min(Math.max(args.wait, 0), maxWait) : 0;
        await waitForJob(seconds);
      }
      const result = mcpTail.then(async () => {
        if (action === 'next') return job ? { id: job.id, prompt: job.prompt, screenshot: job.note?.shot } : { waiting: true };
        if (!job || args.id !== job.id) throw new Error('This job is no longer active.');
        if (action === 'finish') {
          if (!['applied', 'skipped'].includes(args.status)) throw new Error('Status must be applied or skipped.');
          job.finish({ status: args.status, summary: String(args.summary || '') });
          return { accepted: true };
        }
        job.toolCalls++;
        return job.workspace.tool(action, args);
      });
      mcpTail = result.catch(() => {});
      return result;
    }
  };
}
