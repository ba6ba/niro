const token = location.hash.slice(1);
const send = document.getElementById('send');
const summary = document.getElementById('summary');
const feedback = document.getElementById('feedback');
const pages = document.getElementById('pages');
let busy = false;
let generation = 0;

async function request(action, method = 'GET') {
  const response = await fetch('/__niro/' + action, { method, headers: { authorization: 'Bearer ' + token } });
  if (response.status === 401) throw new Error('Open All pending again from your Niro session.');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

async function refresh() {
  const version = ++generation;
  try {
    const { notes, canRun, running } = await request('queue-state');
    if (version !== generation) return;
    const groups = new Map();
    for (const note of notes) {
      const group = groups.get(note.page) || [];
      group.push(note);
      groups.set(note.page, group);
    }
    const count = notes.filter(note => note.sendable).length;
    send.disabled = busy || !canRun || running || !count;
    send.textContent = running ? 'Sending…' : count ? 'Send all (' + count + ')' : 'Send all';
    summary.textContent = running ? 'The agent is working on a batch.'
      : !canRun ? 'Connect an agent to send annotations.'
      : count ? count + ' pending across ' + groups.size + (groups.size === 1 ? ' page' : ' pages') : 'No pending annotations.';
    pages.replaceChildren(...[...groups].map(([page, group]) => {
      const section = element('section');
      const list = element('ul');
      for (const note of group) {
        const row = element('li');
        const detail = element('div');
        detail.append(element('p', note.text), element('p', note.kind + ' · ' + (note.working ? 'agent working' : note.status), 'meta'));
        row.append(element('span', '#' + note.number, 'number'), detail);
        list.append(row);
      }
      section.append(element('h2', page), list);
      return section;
    }));
  } catch (error) {
    if (version !== generation) return;
    send.disabled = true;
    summary.textContent = error.message;
  }
}

send.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  send.disabled = true;
  try {
    const { count } = await request('send-all', 'POST');
    feedback.textContent = count + (count === 1 ? ' annotation queued.' : ' annotations queued.');
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    busy = false;
    void refresh();
  }
});
void refresh();
setInterval(() => { if (!document.hidden && !busy) void refresh(); }, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
