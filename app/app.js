const $ = selector => document.querySelector(selector);
const token = $('[name="niro-session"]').content;
const form = $('form');
const setup = $('.setup');
const connected = $('.session');
const submit = $('button[type=submit]');
const disconnect = $('#disconnect');

const agents = {
  anthropic: ['Claude API', 'Calls Claude directly with native tools and prompt caching. Leave the key blank to use ANTHROPIC_API_KEY or a sign-in from: ant auth login.'],
  adapter: ['OpenAI-compatible API', 'Any chat-completions endpoint: OpenAI, OpenRouter, Ollama, vLLM or your own gateway.'],
  builtin: ['Claude Code', 'Runs your installed Claude Code headless, with only Niro\'s file tools, under your existing sign-in.'],
  opencode: ['OpenCode', 'Uses your local OpenCode 2.x installation and configured provider.'],
  mcp: ['Agent through MCP', 'Your own agent (Claude Code plugin, Cursor, Codex…) pulls notes from Niro over MCP. Setup is shown after connecting.'],
  none: ['Export only', 'Save or export notes. Send requires a coding agent.']
};

let current;
let busy = false;

async function api(method, payload) {
  const response = await fetch('/api/session', {
    method, headers: { 'x-niro-session': token, ...(payload ? { 'content-type': 'application/json' } : {}) },
    ...(payload ? { body: JSON.stringify(payload) } : {})
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result.session;
}

function feedback(text = '') {
  $('#feedback').textContent = text;
}

function updateFields() {
  const agent = form.agent.value, adapter = agent === 'adapter', keyed = adapter || agent === 'anthropic';
  form.target.required = !form.extension.checked;
  $('#target-help').textContent = form.extension.checked
    ? 'Leave blank to connect through the extension only.'
    : 'Use the local URL printed by your dev server.';
  $('#agent-help').textContent = agents[form.agent.value][1];
  $('#model-field').hidden = ['none', 'mcp'].includes(form.agent.value);
  $('#vision-field').hidden = !keyed;
  $('#provider-field').hidden = !adapter;
  $('#url-field').hidden = !adapter || Boolean(form.provider.value);
  $('#key-field').hidden = !keyed;
  $('#effort-field').hidden = agent !== 'anthropic';
  form.apiUrl.required = adapter && !form.provider.value;
  form.model.required = adapter;
  form.model.placeholder = agent === 'anthropic' ? 'claude-opus-5-5' : adapter ? 'Required, e.g. gpt-5.1 or qwen3-coder' : 'Provider default';
}

function display(session, moveFocus = false) {
  current = session;
  setup.hidden = Boolean(session);
  connected.hidden = !session;
  $('#connection').textContent = session?.running ? 'Running a batch' : session ? 'Connected' : 'Disconnected';
  disconnect.disabled = Boolean(session?.running) || busy;
  if (session) {
    const details = { Directory: session.root, Agent: agents[session.agent]?.[0] || session.agent };
    if (session.model) details.Model = session.model;
    if (session.target) details['Dev server'] = session.target;
    $('#details').replaceChildren(...Object.entries(details).flatMap(([label, value]) => {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      const code = document.createElement('code');
      term.textContent = label;
      code.textContent = value;
      description.append(code);
      return [term, description];
    }));
    $('#open').hidden = !session.proxyUrl;
    if (session.proxyUrl) $('#open').href = session.proxyUrl;
    else $('#open').removeAttribute('href');
    $('#extension-settings').hidden = !session.extensionFolder;
    $('#extension-folder').textContent = session.extensionFolder || '';
    $('#extension-link').value = session.extensionUrl || '';
    $('#mcp-settings').hidden = !session.mcpCommand;
    $('#mcp-command').textContent = session.mcpCommand ? JSON.stringify({ mcpServers: { niro: session.mcpCommand } }, null, 2) : '';
    if (moveFocus) (session.proxyUrl ? $('#open') : $('#copy')).focus();
  } else if (moveFocus) {
    form.root.focus();
  }
}

async function change(method, payload) {
  if (busy) return;
  busy = true;
  submit.disabled = disconnect.disabled = true;
  feedback(method === 'POST' ? 'Connecting…' : 'Disconnecting…');
  try {
    display(await api(method, payload), true);
    feedback();
  } catch (error) {
    feedback(error.message);
  } finally {
    busy = false;
    submit.disabled = false;
    disconnect.disabled = Boolean(current?.running);
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  void change('POST', {
    root: form.root.value, target: form.target.value, agent: form.agent.value, model: form.model.value,
    extension: form.extension.checked, vision: form.vision.checked,
    ...(['adapter', 'anthropic'].includes(form.agent.value) && form.apiKey.value && { apiKey: form.apiKey.value }),
    ...(form.agent.value === 'adapter' && { apiUrl: form.provider.value || form.apiUrl.value }),
    ...(form.agent.value === 'anthropic' && { effort: form.effort.value })
  });
  form.apiKey.value = '';
});
form.agent.addEventListener('change', updateFields);
form.provider.addEventListener('change', updateFields);
form.extension.addEventListener('change', updateFields);
disconnect.addEventListener('click', () => change('DELETE'));
$('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#extension-link').value); feedback('Pairing link copied.'); }
  catch { $('#extension-link').select(); feedback('Select and copy the pairing link.'); }
});
updateFields();
api('GET').then(display, error => feedback(error.message));
setInterval(async () => {
  if (!current || busy) return;
  try {
    const prior = current;
    const next = await api('GET');
    if (!busy && current === prior && next?.running !== prior.running) display(next);
  } catch (error) { feedback(error.message); }
}, 1800);
