import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createStore } from '../server/store.mjs';
import { createQueue } from '../server/queue.mjs';
import { addNote, annotationRevision } from '../server/annotations.mjs';
import { noteInput, repo } from './helpers/fixtures.mjs';

const page = 'http://127.0.0.1:5173/';

async function setup(t, config = {}) {
  const root = await repo(t, { 'app.css': '.title { color: red; }\n' });
  const store = await createStore(root);
  let broadcasts = 0;
  const queue = await createQueue(root, store, { agent: 'mcp', canRun: true, ...config }, () => broadcasts++);
  return { root, store, queue, broadcasts: () => broadcasts };
}

async function until(check) {
  for (let i = 0; i < 200; i++) {
    const value = await check();
    if (value) return value;
    await delay(10);
  }
  assert.fail('timed out');
}

test('a bridge restart marks interrupted batches and notes as failed', async t => {
  const root = await repo(t, {});
  const store = await createStore(root);
  await store.update(state => {
    state.batches.push({ id: 'b', status: 'running', ids: ['n'], files: [] });
    state.notes.push({ id: 'n', status: 'running', page, thread: [{ text: 'x', createdAt: 't' }] });
  });
  await createQueue(root, store, { agent: 'mcp', canRun: true }, () => {});
  assert.equal(store.read().batches[0].status, 'interrupted');
  assert.deepEqual([store.read().notes[0].status, store.read().notes[0].summary], ['failed', 'The bridge stopped during this run.']);
});

test('send refuses when the agent cannot run, when nothing is ready, or when approvals are stale', async t => {
  const blocked = await setup(t, { canRun: false });
  await assert.rejects(blocked.queue.send(page), /Git project with an agent/);
  const { store, queue } = await setup(t);
  await assert.rejects(queue.send(page), /no notes ready/);
  const note = await addNote(store, page, noteInput());
  await assert.rejects(queue.send(null), /approve the pending annotations/);
  await assert.rejects(queue.send(null, [{ id: note.id, revision: 'stale' }]), /changed\. Review/);
  await assert.rejects(queue.undo(), /no changes to undo/);
});

test('an MCP client works a note through the job, applies the edit and can undo it', async t => {
  const { root, store, queue } = await setup(t);
  const note = await addNote(store, page, noteInput());
  const blank = await addNote(store, page, noteInput({ targets: [] }));
  assert.equal(await queue.send(null, [note, blank].map(item => ({ id: item.id, revision: annotationRevision(item) }))), 2);

  const job = await until(async () => { const next = await queue.mcp('next', {}); return next.id && next; });
  assert.match(job.prompt, /Make the title larger/);
  assert.equal(queue.isWorking(note.id), true);
  await assert.rejects(queue.mcp('read', { id: 'other', path: 'app.css' }), /no longer active/);
  assert.match((await queue.mcp('read', { id: job.id, path: 'app.css' })).content, /red/);
  await queue.mcp('replace', { id: job.id, path: 'app.css', before: 'red', after: 'blue' });
  await assert.rejects(queue.mcp('finish', { id: job.id, status: 'done' }), /applied or skipped/);
  assert.deepEqual(await queue.mcp('finish', { id: job.id, status: 'applied', summary: 'Blue title' }), { accepted: true });

  await until(() => store.read().batches[0].status === 'finished');
  const [first, second] = store.read().notes;
  assert.deepEqual([first.status, first.summary], ['applied', 'Blue title']);
  assert.deepEqual([second.status, second.summary], ['skipped', 'Not enough context'], 'blank notes never reach the agent');
  assert.match(await readFile(path.join(root, 'app.css'), 'utf8'), /blue/);
  assert.deepEqual((await queue.mcp('next', {})), { waiting: true });

  await queue.undo();
  assert.match(await readFile(path.join(root, 'app.css'), 'utf8'), /red/);
  assert.equal(store.read().notes[0].status, 'undone');
  assert.equal(store.read().batches[0].status, 'undone');
});

test('applied without an edit, or a failing apply, never leaves a note marked applied', async t => {
  const { root, store, queue } = await setup(t);
  await addNote(store, page, noteInput());
  await queue.send(page);
  let job = await until(async () => { const next = await queue.mcp('next', {}); return next.id && next; });
  await queue.mcp('finish', { id: job.id, status: 'applied', summary: 'claimed' });
  await until(() => store.read().batches[0].status === 'finished');
  assert.deepEqual([store.read().notes[0].status, store.read().notes[0].summary], ['skipped', 'Not enough context']);

  await store.update(state => { state.notes[0].status = 'draft'; });
  await queue.send(page);
  job = await until(async () => { const next = await queue.mcp('next', {}); return next.id && next; });
  await queue.mcp('replace', { id: job.id, path: 'app.css', before: 'red', after: 'blue' });
  await writeFile(path.join(root, 'app.css'), '.title { color: green; }\n');
  await queue.mcp('finish', { id: job.id, status: 'applied', summary: 'Blue' });
  await until(() => store.read().batches[1].status === 'failed');
  assert.equal(store.read().notes[0].status, 'failed');
  assert.match(store.read().notes[0].summary, /changed outside Niro/);
  assert.match(await readFile(path.join(root, 'app.css'), 'utf8'), /green/, 'the user edit survives');
});
