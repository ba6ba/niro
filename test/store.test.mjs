import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat, writeFile, mkdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { atomic, createStore } from '../server/store.mjs';
import { jpegData, pngData, tempDir } from './helpers/fixtures.mjs';

test('atomic writes replace the file with private permissions and leave no temporary files', async t => {
  const dir = await tempDir(t);
  const file = path.join(dir, 'state.json');
  await writeFile(file, 'old', { mode: 0o644 });
  await atomic(file, 'new');
  assert.equal(await readFile(file, 'utf8'), 'new');
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  await atomic(file, 'exec', 0o755);
  assert.equal((await stat(file)).mode & 0o777, 0o755);
  assert.deepEqual(await readdir(dir), ['state.json']);
});

test('createStore initialises state, migrates note numbers and persists updates', async t => {
  const root = await tempDir(t);
  const fresh = await createStore(root);
  assert.deepEqual(fresh.read(), { notes: [], batches: [], noteSequences: {} });
  assert.equal((await stat(fresh.dir)).mode & 0o777, 0o700);

  const legacy = { notes: [{ page: 'p', id: 'a' }, { page: 'p', id: 'b', number: 7 }, { page: 'q', id: 'c' }], batches: [] };
  await writeFile(path.join(root, '.niro', 'annotations.json'), JSON.stringify(legacy));
  const store = await createStore(root);
  assert.deepEqual(store.read().notes.map(note => note.number), [1, 7, 1]);
  assert.deepEqual(store.read().noteSequences, { p: 7, q: 1 });

  await store.update(state => { state.batches.push({ id: 'x' }); });
  const reopened = await createStore(root);
  assert.deepEqual(reopened.read().batches, [{ id: 'x' }]);
});

test('updates run in order and a failing mutator leaves state unchanged', async t => {
  const store = await createStore(await tempDir(t));
  const order = [];
  const slow = store.update(async state => { await new Promise(resolve => setTimeout(resolve, 20)); state.notes.push('a'); order.push('a'); });
  const fast = store.update(state => { state.notes.push('b'); order.push('b'); return state.notes.length; });
  await slow;
  assert.equal(await fast, 2);
  assert.deepEqual(order, ['a', 'b']);
  await assert.rejects(store.update(state => { state.notes.push('c'); throw new Error('nope'); }), /nope/);
  assert.deepEqual(store.read().notes, ['a', 'b']);
  assert.equal(await store.update(state => state.notes.length), 2, 'the queue keeps working after a failure');
});

test('corrupt state is reported instead of silently reset', async t => {
  const root = await tempDir(t);
  await mkdir(path.join(root, '.niro'));
  await writeFile(path.join(root, '.niro', 'annotations.json'), '{broken');
  await assert.rejects(createStore(root), SyntaxError);
});

test('.niro must be a real directory', async t => {
  const root = await tempDir(t);
  const elsewhere = await tempDir(t);
  await symlink(elsewhere, path.join(root, '.niro'));
  await assert.rejects(createStore(root), /requires a local directory/);
});

test('screenshots are checked by data URL, magic bytes and name', async t => {
  const store = await createStore(await tempDir(t));
  const id = '00000000-0000-4000-8000-000000000000';
  assert.equal(await store.saveShot(id, pngData), id + '.png');
  assert.equal(await store.saveShot(id, jpegData), id + '.jpg');
  assert.deepEqual([...await store.shot(id + '.png')].slice(0, 4), [0x89, 0x50, 0x4e, 0x47]);
  await assert.rejects(store.saveShot(id, 'data:image/gif;base64,R0lGOD'), /PNG or JPEG/);
  await assert.rejects(store.saveShot(id, 'data:image/png;base64,' + Buffer.from('not a png').toString('base64')), /format is invalid/);
  await assert.rejects(store.saveShot(id, 'data:image/png;base64,' + 'A'.repeat(5_500_004)), /under 4 MB/);
  assert.throws(() => store.shot('../annotations.json'), /Unknown screenshot/);
  assert.throws(() => store.shot(id + '.gif'), /Unknown screenshot/);
});
