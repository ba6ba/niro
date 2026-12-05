import { randomUUID } from 'node:crypto';
import { annotationRevision, canSendNote } from './annotations.mjs';
import { detectBreakpoints } from './breakpoints.mjs';
import { notePrompt } from './agents/prompt.mjs';
import { runAgent } from './agents/providers.mjs';
import { applySnapshot, createWorkspace, snapshot } from './snapshots.mjs';

export async function createQueue(root, store, config, broadcast) {
  let processing = false;
  let workingNote = null;
  let job = null;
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

  async function finishBatch(batch) {
    const results = new Map();
    let files = [];
    try {
      const workspace = createWorkspace(root);
      const breakpoints = await detectBreakpoints(workspace);
      for (const id of batch.ids) {
        const note = store.read().notes.find(item => item.id === id);
        if (!note.targets.length) {
          results.set(id, { status: 'skipped', summary: 'Not enough context' });
          continue;
        }
        const savepoint = workspace.savepoint();
        try {
          workingNote = id;
          await mark(id, 'running', '', batch.id);
          const before = await workspace.changes();
          const prompt = notePrompt(note, breakpoints);
          let image;
          if (note.shot && config.vision) {
            const bytes = await store.shot(note.shot);
            image = 'data:image/' + (note.shot.endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + bytes.toString('base64');
          }
          const result = config.agent === 'mcp'
            ? await awaitMcp(note, prompt, workspace)
            : await runAgent(config, prompt, workspace, image);
          const after = await workspace.changes();
          const changed = before.length !== after.length || before.some((entry, index) => {
            return after[index]?.name !== entry.name || !after[index].after.equals(entry.after);
          });
          if (result.status === 'applied' && changed) {
            results.set(id, { status: 'applied', summary: result.summary || 'Updated source' });
          } else {
            workspace.discard(savepoint);
            results.set(id, { status: 'skipped', summary: 'Not enough context' });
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
        const { status, summary } = results.get(note.id);
        Object.assign(note, { status, summary: String(summary).slice(0, 500), batchId: batch.id });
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

  function awaitMcp(note, prompt, workspace) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        job = null;
        reject(new Error('The MCP client did not finish this note within 15 minutes.'));
      }, 15 * 60_000);
      job = { id: randomUUID(), note, prompt, workspace, resolve, timer };
    });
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
    mcp(action, args) {
      const result = mcpTail.then(async () => {
        if (action === 'next') return job ? { id: job.id, prompt: job.prompt, screenshot: job.note.shot } : { waiting: true };
        if (!job || args.id !== job.id) throw new Error('This job is no longer active.');
        if (action === 'finish') {
          if (!['applied', 'skipped'].includes(args.status)) throw new Error('Status must be applied or skipped.');
          const current = job;
          job = null;
          clearTimeout(current.timer);
          current.resolve({ status: args.status, summary: String(args.summary || '') });
          return { accepted: true };
        }
        return job.workspace.tool(action, args);
      });
      mcpTail = result.catch(() => {});
      return result;
    }
  };
}
