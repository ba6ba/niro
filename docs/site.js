const byId = (id) => document.getElementById(id);

const reset = byId('reset');
const controls = byId('demo-controls');
const comment = byId('comment');
const pin = byId('pin');
const inbox = byId('inbox');
const count = byId('count');
const panel = byId('demo-panel');
const form = byId('note-form');
const note = byId('note');
const review = byId('review');
const handoff = byId('handoff');
const send = byId('send');
const status = byId('demo-status');
const stepTitle = byId('demo-step');

const steps = {
  idle: ['Pin a note to the page.', 'Choose Comment in the toolbar to start.'],
  placing: ['Pick an element.', 'Select the pin on the Add to bag button.'],
  editing: ['Describe the change.', 'Edit the sample note or write your own.'],
  saved: ['Your note is saved.', 'Open Inbox to review it.'],
  review: ['Review the feedback.', 'Preview what your agent would receive.'],
  handoff: ['Context goes with it.', 'Niro sends these details to your configured agent.'],
};

let savedNote = '';

function showStep(step) {
  const placing = step === 'placing';
  const editing = step === 'editing';
  const reviewing = step === 'review';
  const previewing = step === 'handoff';

  comment.setAttribute('aria-pressed', String(placing || editing));
  pin.hidden = step === 'idle';
  pin.disabled = !placing && !savedNote;
  pin.textContent = savedNote ? '1' : '+';
  pin.setAttribute('aria-label', savedNote ? 'Open feedback on Add to bag' : 'Pin feedback to Add to bag');
  form.hidden = !editing;
  review.hidden = !reviewing;
  handoff.hidden = !previewing;
  panel.hidden = !editing && !reviewing && !previewing;
  inbox.disabled = !savedNote;
  inbox.setAttribute('aria-expanded', String(reviewing || previewing));
  count.hidden = !savedNote;
  const [title, instruction] = steps[step];
  stepTitle.textContent = title;
  status.textContent = instruction;
}

comment.addEventListener('click', () => {
  if (comment.getAttribute('aria-pressed') === 'true') {
    showStep(savedNote ? 'saved' : 'idle');
    return;
  }

  showStep('placing');
  pin.focus();
});

pin.addEventListener('click', () => {
  showStep('editing');
  note.focus();
});

note.addEventListener('input', () => note.setCustomValidity(''));

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = note.value.trim();
  if (!value) {
    note.setCustomValidity('Enter a note before saving.');
    note.reportValidity();
    return;
  }

  savedNote = value;
  const viewport = byId('sample-content');
  byId('saved-note').textContent = savedNote;
  byId('sent-note').textContent = savedNote;
  byId('handoff-context').textContent = `${viewport.clientWidth} × ${viewport.clientHeight}`;
  showStep('saved');
  inbox.focus();
});

inbox.addEventListener('click', () => {
  const open = inbox.getAttribute('aria-expanded') === 'true';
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
  savedNote = '';
  showStep('idle');
  comment.focus();
});

handoff.tabIndex = -1;
showStep('idle');
controls.hidden = false;
reset.hidden = false;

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
