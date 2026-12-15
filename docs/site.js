import { mountInk } from './demo-ink.js';

const byId = (id) => document.getElementById(id);
const toolButtons = [...document.querySelectorAll('[data-tool]')];

const controls = byId('demo-controls');
const comment = byId('comment');
const pin = byId('pin');
const pinMarker = byId('pin-marker');
const palette = byId('palette');
const colors = [...palette.querySelectorAll('input')];
const inbox = byId('inbox');
const panel = byId('demo-panel');
const form = byId('note-form');
const note = byId('note');
const send = byId('send');
const handoff = byId('handoff');
const viewport = byId('sample-content');
const placeShape = byId('place-shape');
const reset = byId('reset');

const names = { comment: 'Comment', arrow: 'Arrow', circle: 'Circle', background: 'Background' };
const colorNames = { black: 'Black', gray: 'Gray', white: 'White' };
const steps = {
  idle: ['Mark up this page.', 'Choose Comment, Arrow, Circle, or Background above the storefront.'],
  placing: ['Pick an element.', 'Select Add to bag to pin a comment beside it.'],
  drawing: ['Draw on the page.', 'Drag across the storefront to draw, or place an example on the button.'],
  editing: ['Describe the change.', 'Edit the sample note or write your own.'],
  saved: ['Your note is saved.', 'Open Inbox to review it.'],
  review: ['Review the feedback.', 'Preview what your agent would receive.'],
  handoff: ['Context goes with it.', 'Niro sends these details to your configured agent.'],
};
const defaultNotes = {
  comment: 'Give this button a little more breathing room.',
  arrow: 'Increase the padding on this button.',
  circle: 'Give the circled area more breathing room.',
};

let step = 'idle';
let draft;
let saved;
let inkColor = 'black';
let backgroundColor = 'white';

const drawingTool = (kind) => kind === 'arrow' || kind === 'circle';
const updateInk = mountInk(byId('ink-canvas'), (mark) => {
  draft.mark = mark;
  openEditor();
});

function targetFor(annotation) {
  if (annotation.kind === 'background') return ['Storefront background', '.sample-app'];
  if (annotation.kind === 'comment') return ['Add to bag', '.add-to-bag'];
  const { from, to } = annotation.mark;
  const point = annotation.kind === 'arrow' ? to : { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const bounds = viewport.getBoundingClientRect();
  const hit = document.elementsFromPoint(
    bounds.left + point.x * bounds.width, bounds.top + point.y * bounds.height,
  );
  if (hit.some((element) => element === pin)) return ['Add to bag', '.add-to-bag'];
  if (hit.some((element) => element.matches('.product img'))) return ['Product image', '.product img'];
  if (hit.some((element) => element.matches('.product-title'))) return ['Product title', '.product-title'];
  if (hit.some((element) => element.matches('.product-caption'))) return ['Product description', '.product-caption'];
  return ['Storefront', '.sample-app'];
}

function showStep(next) {
  step = next;
  const editing = step === 'editing';
  const drawing = step === 'drawing';
  const placing = step === 'placing';
  const active = editing || drawing || placing ? draft : undefined;
  const visible = active ?? saved;
  const pinActive = placing || editing && draft.kind === 'comment';
  const pinSaved = !active && saved?.kind === 'comment';
  const paletteVisible = active && active.kind !== 'comment';

  toolButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tool === active?.kind)));
  pin.disabled = !(pinActive || pinSaved);
  pinMarker.hidden = !(pinActive || pinSaved);
  pinMarker.textContent = pinSaved ? '1' : '+';
  pin.setAttribute('aria-label', pinSaved ? 'Open feedback on Add to bag' : 'Pin feedback to Add to bag');
  palette.hidden = !paletteVisible;
  if (paletteVisible) {
    const label = active.kind === 'background' ? 'Background color preview' : 'Ink color';
    byId('palette-name').textContent = label;
    byId('palette-caption').textContent = label;
    colors.forEach((input) => { input.checked = input.value === active.color; });
  }

  placeShape.hidden = !drawing;
  if (drawing) placeShape.textContent = `Place example ${draft.kind}`;
  viewport.dataset.background = visible?.kind === 'background' ? visible.color : '';
  updateInk(visible?.mark, drawing ? draft.kind : undefined, inkColor);
  form.hidden = !editing;
  byId('review').hidden = step !== 'review';
  handoff.hidden = step !== 'handoff';
  panel.hidden = !editing && step !== 'review' && step !== 'handoff';
  inbox.disabled = !saved;
  inbox.setAttribute('aria-expanded', String(step === 'review' || step === 'handoff'));
  byId('count').hidden = !saved;
  const [title, instruction] = steps[step];
  byId('demo-step').textContent = title;
  byId('demo-status').textContent = instruction;
}

function backgroundNote() {
  return `Change the storefront background to ${draft.color}.`;
}

function openEditor(focusNote = true) {
  draft.target ??= targetFor(draft);
  byId('note-target').textContent = draft.target[0];
  note.value = draft.text ?? (draft.kind === 'background' ? backgroundNote() : defaultNotes[draft.kind]);
  note.setCustomValidity('');
  showStep('editing');
  if (focusNote) note.focus();
}

function leaveDraft() {
  draft = undefined;
  showStep(saved ? 'saved' : 'idle');
}

toolButtons.forEach((button) => button.addEventListener('click', () => {
  const kind = button.dataset.tool;
  if (button.getAttribute('aria-pressed') === 'true') {
    leaveDraft();
    return;
  }
  draft = { kind, color: kind === 'background' ? backgroundColor : inkColor };
  if (kind === 'background') {
    openEditor(false);
    colors.find((input) => input.checked)?.focus();
  } else if (drawingTool(kind)) showStep('drawing');
  else {
    showStep('placing');
    pin.focus();
  }
}));

pin.addEventListener('click', () => {
  if (!draft) draft = { ...saved };
  openEditor();
});

palette.addEventListener('change', (event) => {
  const color = event.target.value;
  const previousNote = draft.kind === 'background' ? backgroundNote() : '';
  draft.color = color;
  if (draft.kind === 'background') {
    backgroundColor = color;
    if (note.value === previousNote) note.value = backgroundNote();
  } else {
    inkColor = color;
    if (draft.mark) draft.mark = { ...draft.mark, color };
  }
  showStep(step);
});

placeShape.addEventListener('click', () => {
  const bounds = viewport.getBoundingClientRect();
  const target = pin.getBoundingClientRect();
  const point = (x, y) => ({ x: (x - bounds.left) / bounds.width, y: (y - bounds.top) / bounds.height });
  const left = target.left - 6;
  const top = target.top - 6;
  draft.mark = {
    kind: draft.kind,
    color: draft.color,
    from: draft.kind === 'circle' ? point(left, top) : point(left - 32, top - 28),
    to: draft.kind === 'circle'
      ? point(target.right + 6, target.bottom + 6)
      : point(target.left + 2, target.top + target.height / 2),
  };
  draft.target = ['Add to bag', '.add-to-bag'];
  openEditor();
});

note.addEventListener('input', () => note.setCustomValidity(''));
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = note.value.trim();
  if (!text) {
    note.setCustomValidity('Enter a note before saving.');
    note.reportValidity();
    return;
  }

  saved = { ...draft, text };
  draft = undefined;
  const markup = saved.kind === 'comment' ? 'Comment' : `${names[saved.kind]} · ${colorNames[saved.color]}`;
  const [, selector] = saved.target;
  byId('saved-note').textContent = text;
  byId('sent-note').textContent = text;
  byId('review-context').textContent = `${markup} · ${selector}`;
  byId('handoff-target').textContent = selector;
  byId('handoff-markup').textContent = markup;
  byId('handoff-context').textContent = `${viewport.clientWidth} × ${viewport.clientHeight}`;
  showStep('saved');
  inbox.focus();
});

inbox.addEventListener('click', () => {
  const open = inbox.getAttribute('aria-expanded') === 'true';
  draft = undefined;
  showStep(open ? 'saved' : 'review');
  if (!open) send.focus();
});

send.addEventListener('click', () => {
  showStep('handoff');
  handoff.focus();
});

reset.addEventListener('click', () => {
  form.reset();
  note.setCustomValidity('');
  saved = undefined;
  inkColor = 'black';
  backgroundColor = 'white';
  leaveDraft();
  comment.focus();
});

handoff.tabIndex = -1;
showStep('idle');
controls.hidden = false;
reset.hidden = false;

const hero = byId('hero');
const motion = matchMedia('(prefers-reduced-motion: no-preference) and (pointer: fine)');
hero.addEventListener('pointermove', (event) => {
  if (!motion.matches) return;
  const bounds = hero.getBoundingClientRect();
  hero.style.setProperty('--pointer-x', `${event.clientX - bounds.left}px`);
  hero.style.setProperty('--pointer-y', `${event.clientY - bounds.top}px`);
});

const copy = byId('copy');
const commands = byId('commands');
const copyStatus = byId('copy-status');

if (navigator.clipboard?.writeText) {
  let resetCopyLabel;
  copy.hidden = false;
  copy.addEventListener('click', async () => {
    clearTimeout(resetCopyLabel);
    try {
      await navigator.clipboard.writeText(commands.textContent);
      copy.textContent = 'Copied';
      copyStatus.textContent = 'Commands copied to clipboard.';
    } catch {
      copy.textContent = 'Copy failed';
      copyStatus.textContent = 'Could not copy commands. Select the terminal text to copy it.';
    }
    resetCopyLabel = setTimeout(() => {
      copy.textContent = 'Copy commands';
      copyStatus.textContent = '';
    }, 2500);
  });
}
