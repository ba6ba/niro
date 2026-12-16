import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../server/store.mjs';
import { addNote, annotationRevision, canSendNote, clearNotes, pageId, reviewState, updateNote } from '../server/annotations.mjs';
import { noteInput, pngData, tempDir } from './helpers/fixtures.mjs';

const page = 'http://127.0.0.1:5173/shop';

test('pageId keeps origin and path, and rejects non-HTTP or credentialed URLs', () => {
  assert.equal(pageId('http://127.0.0.1:5173/shop?x=1#top'), page);
  assert.equal(pageId('https://example.com'), 'https://example.com/');
  for (const raw of ['file:///etc/passwd', 'javascript:alert(1)', 'http://user:pw@example.com/', 'not a url', 42, 'http://a/' + 'x'.repeat(3000)]) {
    assert.throws(() => pageId(raw), raw === 42 ? undefined : /invalid|HTTP/);
  }
});

test('review state and send eligibility follow status and manual review', () => {
  assert.equal(reviewState({ status: 'draft' }), 'open');
  assert.equal(reviewState({ status: 'applied' }), 'addressed');
  assert.equal(reviewState({ status: 'applied', review: 'resolved' }), 'resolved');
  for (const status of ['draft', 'failed', 'undone']) assert.equal(canSendNote({ status }), true, status);
  for (const status of ['queued', 'running', 'applied', 'skipped']) assert.equal(canSendNote({ status }), false, status);
  assert.equal(canSendNote({ status: 'draft', review: 'addressed' }), false);
  const note = { thread: [{ text: 'a', createdAt: 't1' }, { text: 'b', createdAt: 't2' }] };
  assert.equal(annotationRevision(note), '2:t2');
});

test('addNote validates input, trims targets and numbers notes per page', async t => {
  const store = await createStore(await tempDir(t));
  for (const [input, message] of [
    [{ kind: 'laser' }, /type is invalid/],
    [{ anchor: { x: 'a', y: 1 } }, /position is invalid/],
    [{ anchor: { x: Infinity, y: 1 } }, /position is invalid/],
    [{ viewport: { width: 0, height: 10 } }, /viewport is invalid/],
    [{ viewport: { width: 30000, height: 10 } }, /viewport is invalid/],
    [{ text: '   ' }, /Write a note/],
    [{ kind: 'circle', stroke: [{ x: 1, y: 1 }] }, /longer stroke/],
    [{ kind: 'background', targets: [] }, /page background/]
  ]) await assert.rejects(addNote(store, page, noteInput(input)), message);

  const targets = Array.from({ length: 20 }, (_, i) => ({ selector: '.t' + i, text: 'x'.repeat(500), html: 7, keys: Array(20).fill('k') }));
  const first = await addNote(store, page, noteInput({ targets: [...targets, { notASelector: true }], text: 'y'.repeat(5000) }));
  assert.equal(first.targets.length, 12);
  assert.equal(first.targets[0].text.length, 300);
  assert.equal(first.targets[0].html, '');
  assert.equal(first.targets[0].keys.length, 8);
  assert.equal(first.thread[0].text.length, 3000);
  assert.equal(first.status, 'draft');
  assert.deepEqual(first.stroke, []);
  assert.equal(first.color, undefined);

  const drawing = await addNote(store, page, noteInput({ kind: 'arrow', stroke: [{ x: 0, y: 0 }, { x: 5, y: 5 }], color: 'purple', shot: pngData }));
  assert.equal(drawing.color, 'white', 'unknown pen colors fall back to white');
  assert.match(drawing.shot, /\.png$/);
  const background = await addNote(store, page, noteInput({
    kind: 'background', targets: [{ selector: 'main', text: 'secret', backgroundColor: 'rgb(0, 0, 0)', backgroundImage: 'yes' }, { selector: 'aside' }]
  }));
  assert.deepEqual(background.targets.map(item => [item.selector, item.text, item.backgroundImage]), [['main', '', false]]);
  const other = await addNote(store, 'http://127.0.0.1:5173/other', noteInput());
  assert.deepEqual([first.number, drawing.number, background.number, other.number], [1, 2, 3, 1]);
});

test('updateNote handles replies, reviews and deletes, and refuses notes in flight', async t => {
  const store = await createStore(await tempDir(t));
  const note = await addNote(store, page, noteInput());
  await assert.rejects(updateNote(store, 'http://127.0.0.1:5173/elsewhere', { id: note.id, text: 'x' }, 'reply'), /no longer available/);
  await assert.rejects(updateNote(store, page, { id: note.id, state: 'resolved' }, 'review'), /addressed before resolving/);
  assert.equal((await updateNote(store, page, { id: note.id, state: 'addressed' }, 'review')).review, 'addressed');
  assert.equal((await updateNote(store, page, { id: note.id, state: 'resolved' }, 'review')).review, 'resolved');
  await assert.rejects(updateNote(store, page, { id: note.id, state: 'bogus' }, 'review'), /addressed before resolving/);

  const replied = await updateNote(store, page, { id: note.id, text: 'Also bold.' }, 'reply');
  assert.equal(replied.review, undefined, 'a reply reopens the thread');
  assert.equal(replied.thread.length, 2);
  for (let i = replied.thread.length; i < 25; i++) await updateNote(store, page, { id: note.id, text: 'more ' + i }, 'reply');
  await assert.rejects(updateNote(store, page, { id: note.id, text: 'one too many' }, 'reply'), /thread is full/);

  await store.update(state => { state.notes[0].status = 'running'; });
  await assert.rejects(updateNote(store, page, { id: note.id }, 'delete'), /Wait for this note/);
  await assert.rejects(clearNotes(store, page), /Wait for the current batch/);
  await store.update(state => { state.notes[0].status = 'failed'; });
  await updateNote(store, page, { id: note.id }, 'delete');
  assert.equal(store.read().notes.length, 0);
});

test('clearNotes only removes the given page', async t => {
  const store = await createStore(await tempDir(t));
  await addNote(store, page, noteInput());
  await addNote(store, page, noteInput());
  await addNote(store, 'http://127.0.0.1:5173/keep', noteInput());
  assert.deepEqual(await clearNotes(store, page), { count: 2 });
  assert.deepEqual(store.read().notes.map(note => note.page), ['http://127.0.0.1:5173/keep']);
  assert.equal((await addNote(store, page, noteInput())).number, 3, 'numbers are never reused on a page');
});

test('blank comments keep a sanitised surface; other notes never do', async t => {
  const store = await createStore(await tempDir(t));
  const surface = { selector: 'main', tag: 'main', html: '<main>', backgroundColor: 'rgb(0, 0, 0)', backgroundImage: 'yes', text: 'secret' };
  const blank = await addNote(store, page, noteInput({ targets: [], surface }));
  assert.deepEqual(blank.surface, { selector: 'main', tag: 'main', html: '<main>', backgroundColor: 'rgb(0, 0, 0)', backgroundImage: false });
  assert.equal((await addNote(store, page, noteInput({ surface }))).surface, undefined, 'a note with a target has no surface');
  assert.equal((await addNote(store, page, noteInput({ targets: [], surface: { selector: '' } }))).surface, undefined);
});
