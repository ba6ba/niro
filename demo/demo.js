const changes = [
  { id: 'WEB-218', title: 'Navigation spacing', page: 'Home', path: '/', width: '1280 px', description: 'Check the spacing between the wordmark and primary links on wide screens.' },
  { id: 'WEB-219', title: 'Plan comparison table', page: 'Pricing', path: '/pricing', width: '1024 px', description: 'Review the alignment of the price columns and plan names at tablet widths.' },
  { id: 'WEB-223', title: 'Contact form errors', page: 'Contact', path: '/contact', width: '390 px', description: 'Check that field-level errors are readable and leave room for the submit button.' },
  { id: 'WEB-226', title: 'Article heading line breaks', page: 'Changelog', path: '/changelog', width: '768 px', description: 'Check how long release titles wrap at the reading width.' },
  { id: 'WEB-212', title: 'Keyboard focus ring', page: 'All pages', path: '/', width: '1440 px', description: 'Verify keyboard focus across the primary navigation and footer links.' },
  { id: 'WEB-215', title: 'Footer link order', page: 'All pages', path: '/', width: '390 px', description: 'Check that the link groups retain their order when stacked.' }
];

const reviewed = new Set(['WEB-212', 'WEB-215']);
let filter = 'all';
let selected = changes[0];
const search = document.querySelector('#search');
const body = document.querySelector('tbody');
const filterButtons = [...document.querySelectorAll('[data-filter]')];
const reviewButton = document.querySelector('#toggle-review');

function render(focusId) {
  const query = search.value.trim().toLowerCase();
  const matches = changes.filter(change => {
    const searchable = [change.id, change.title, change.page].join(' ').toLowerCase();
    const matchesFilter = filter === 'all' || reviewed.has(change.id) === (filter === 'reviewed');
    return matchesFilter && searchable.includes(query);
  });
  if (!matches.includes(selected)) selected = matches[0];
  body.replaceChildren();
  let focusTarget;
  for (const change of matches) {
    const row = body.insertRow();
    row.toggleAttribute('data-selected', change === selected);
    const link = document.createElement('button');
    link.className = 'change-button';
    link.type = 'button';
    link.setAttribute('aria-pressed', String(change === selected));
    const code = document.createElement('code');
    code.textContent = change.id;
    const title = document.createElement('span');
    title.textContent = change.title;
    link.append(code, title);
    link.onclick = () => { selected = change; render(change.id); };
    row.insertCell().append(link);
    row.insertCell().textContent = change.page;
    const badge = document.createElement('span');
    badge.className = 'row-status';
    const isReviewed = reviewed.has(change.id);
    badge.toggleAttribute('data-reviewed', isReviewed);
    badge.textContent = isReviewed ? 'Reviewed' : 'Open';
    row.insertCell().append(badge);
    if (change.id === focusId) focusTarget = link;
  }
  document.querySelector('#no-results').hidden = matches.length > 0;
  document.querySelector('.detail').hidden = !selected;
  if (selected) {
    document.querySelector('#change-id').textContent = selected.id;
    document.querySelector('#change-title').textContent = selected.title;
    document.querySelector('#change-description').textContent = selected.description;
    document.querySelector('#change-path').textContent = selected.path;
    document.querySelector('#change-width').textContent = selected.width;
    reviewButton.textContent = reviewed.has(selected.id) ? 'Reopen change' : 'Mark reviewed';
  }
  document.querySelector('progress').value = reviewed.size;
  document.querySelector('#progress-text').textContent = reviewed.size + ' of ' + changes.length + ' reviewed';
  const counts = { all: changes.length, open: changes.length - reviewed.size, reviewed: reviewed.size };
  for (const button of filterButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    button.querySelector('span').textContent = counts[button.dataset.filter];
  }
  focusTarget?.focus();
}

for (const button of filterButtons) {
  button.onclick = () => { filter = button.dataset.filter; render(); };
}
search.oninput = () => render();
reviewButton.onclick = () => {
  if (reviewed.has(selected.id)) reviewed.delete(selected.id);
  else reviewed.add(selected.id);
  render();
  if (document.querySelector('.detail').hidden) filterButtons.find(button => button.dataset.filter === filter)?.focus();
};
render();
