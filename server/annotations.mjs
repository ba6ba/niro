import { randomUUID } from 'node:crypto';

const penColors = new Set(['red', 'blue', 'yellow', 'white']);
const geometry = new Set(['comment', 'background', 'circle', 'arrow', 'underline', 'scribble']);
const finite = (value, max = 10_000_000) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= max;
const string = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
const message = value => {
  const text = string(value, 3000).trim();
  if (!text) throw new Error('Write a note first.');
  return { text, createdAt: new Date().toISOString() };
};

function point(value) {
  if (!finite(value?.x) || !finite(value?.y)) throw new Error('The annotation position is invalid.');
  return { x: value.x, y: value.y };
}

export function reviewState(note) {
  return note.review ?? (note.status === 'applied' ? 'addressed' : 'open');
}

export function canSendNote(note) {
  return reviewState(note) === 'open' && ['draft', 'failed', 'undone'].includes(note.status);
}

export function annotationRevision(note) {
  return note.thread.length + ':' + note.thread.at(-1).createdAt;
}

export function pageId(raw) {
  if (typeof raw !== 'string' || raw.length > 3000) throw new Error('The page URL is invalid.');
  let page;
  try { page = new URL(raw); } catch { throw new Error('The page URL is invalid.'); }
  if (!['http:', 'https:'].includes(page.protocol) || page.username || page.password) throw new Error('Choose an HTTP or HTTPS page.');
  return page.origin + page.pathname;
}

export async function addNote(store, page, input) {
  const { kind, viewport } = input;
  if (!geometry.has(kind)) throw new Error('The annotation type is invalid.');
  const anchor = point(input.anchor);
  if (!finite(viewport?.width, 20000) || !finite(viewport?.height, 20000) || viewport.width < 1 || viewport.height < 1) {
    throw new Error('The capture viewport is invalid.');
  }
  const targets = (Array.isArray(input.targets) ? input.targets : []).slice(0, 12).filter(target => typeof target?.selector === 'string')
    .map(target => ({
      selector: string(target.selector, 1200), text: string(target.text, 300), html: string(target.html, 1200),
      tag: string(target.tag, 50), keys: (Array.isArray(target.keys) ? target.keys : []).slice(0, 8).map(value => string(value, 100)),
      ...(kind === 'background' && { text: '', backgroundColor: string(target.backgroundColor, 100), backgroundImage: target.backgroundImage === true })
    }));
  const drawing = !['comment', 'background'].includes(kind);
  const surface = kind === 'comment' && !targets.length && typeof input.surface?.selector === 'string' && input.surface.selector
    ? {
      selector: string(input.surface.selector, 1200), tag: string(input.surface.tag, 50), html: string(input.surface.html, 1200),
      backgroundColor: string(input.surface.backgroundColor, 100), backgroundImage: input.surface.backgroundImage === true
    }
    : null;
  if (kind === 'background') {
    targets.splice(1);
    if (!targets.length || !targets[0].selector) throw new Error('Choose a page background.');
  }
  const stroke = !drawing ? [] : (Array.isArray(input.stroke) ? input.stroke : []).slice(0, 1200).map(point);
  if (drawing && stroke.length < 2) throw new Error('Draw a longer stroke.');
  const id = randomUUID();
  const note = {
    id, kind, page, anchor, targets, stroke, thread: [message(input.text)], status: 'draft',
    viewport: { width: viewport.width, height: viewport.height }
  };
  if (drawing) note.color = penColors.has(input.color) ? input.color : 'white';
  if (surface) note.surface = surface;
  if (input.shot) note.shot = await store.saveShot(id, input.shot);
  await store.update(state => {
    note.number = (state.noteSequences[page] ?? 0) + 1;
    state.noteSequences[page] = note.number;
    state.notes.push(note);
  });
  return note;
}

export async function updateNote(store, page, input, operation) {
  return store.update(state => {
    const note = state.notes.find(item => item.id === input.id && item.page === page);
    if (!note) throw new Error('This note is no longer available.');
    if (['queued', 'running'].includes(note.status)) throw new Error('Wait for this note to finish.');
    if (operation === 'delete') {
      state.notes = state.notes.filter(item => item !== note);
      return;
    }
    if (operation === 'review') {
      const current = reviewState(note);
      if (input.state === 'addressed' || (input.state === 'resolved' && current !== 'open')) {
        note.review = input.state;
        return note;
      }
      throw new Error('Mark this note addressed before resolving it.');
    }
    if (note.thread.length >= 25) throw new Error('This thread is full. Add a new annotation to continue.');
    note.thread.push(message(input.text));
    delete note.review;
    Object.assign(note, { status: 'draft', summary: '' });
    return note;
  });
}

export async function clearNotes(store, page) {
  return store.update(state => {
    const notes = state.notes.filter(note => note.page === page);
    if (notes.some(note => ['queued', 'running'].includes(note.status))) {
      throw new Error('Wait for the current batch before clearing annotations on this page.');
    }
    state.notes = state.notes.filter(note => note.page !== page);
    return { count: notes.length };
  });
}
