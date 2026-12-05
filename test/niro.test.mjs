import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { projectConfig } from '../server/config.mjs';
import { startApp } from '../server/app.mjs';
import { startBridge } from '../server/index.mjs';
import { prepareExtension } from '../server/extension.mjs';
import { git } from '../server/snapshots.mjs';

async function fixture(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'niro-test-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'app.css');
  const original = '.title { font-size: 24px; }\n@media (min-width: 900px) { .title { font-size: 48px; } }\n';
  git(root, ['init', '-q']);
  await writeFile(source, original);
  await writeFile(path.join(root, 'notes.md'), 'original\n');
  git(root, ['add', 'app.css', 'notes.md']);
  await writeFile(path.join(root, 'notes.md'), 'independent user edit\n');
  return { root, source, original };
}

async function listen(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

function api(origin, token, page) {
  return async (action, data, expected = 200, extra = {}) => {
    const url = new URL('/__niro/' + action, origin);
    if (!data) url.searchParams.set('page', page);
    const response = await fetch(url, {
      method: data ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token, ...(data ? { 'content-type': 'application/json' } : {}), ...extra },
      ...(data ? { body: JSON.stringify({ page, ...data }) } : {})
    });
    assert.equal(response.status, expected, action);
    return response.json();
  };
}

function annotation(overrides = {}) {
  return {
    kind: 'comment', text: 'Set the desktop title to 40px.', anchor: { x: 17, y: 30 },
    viewport: { width: 1440, height: 900 }, targets: [{ selector: '.title', text: 'Page title' }],
    ...overrides
  };
}

async function waitFor(callback) {
  for (let i = 0; i < 100; i++) {
    const value = await callback();
    if (value) return value;
    await delay(30);
  }
  assert.fail('Timed out waiting for the expected bridge state.');
}

test('proxy injects the overlay, relays HMR sockets, and rejects an unauthenticated bridge connection', async t => {
  const { root } = await fixture(t);
  const target = await listen(t, (req, res) => {
    const policy = "default-src 'none'; script-src 'self'";
    res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': policy });
    res.end('<html><head><title>Sample</title></head><body>sample</body></html>');
  });
  const upstream = new WebSocketServer({ server: target.server });
  t.after(() => upstream.close());
  upstream.on('connection', socket => socket.send('hot update'));
  const bridge = await startBridge({ root, target: new URL(target.origin), port: 0, agent: 'none' });
  t.after(() => bridge.close());
  const response = await fetch(bridge.origin);
  const html = await response.text();
  assert.match(response.headers.get('content-security-policy'), /script-src-elem 'self' 'nonce-/);
  assert.equal([...html.matchAll(/src="\/__niro\//g)].length, 3);
  const bootstrap = /data-niro="([^"]+)"/.exec(html)[1];
  const { token } = JSON.parse(Buffer.from(bootstrap, 'base64url').toString());
  const client = api(bridge.origin, token, target.origin + '/');
  assert.deepEqual((await client('state')).notes, []);
  await api(bridge.origin, 'wrong', target.origin + '/')('state', null, 401);
  await client('state', null, 401, { origin: 'https://unrelated.example' });
  const origin = bridge.origin.replace('http:', 'ws:');
  const bad = new WebSocket(origin + '/__niro/events?token=' + encodeURIComponent('é'.repeat(43)), { origin: bridge.origin });
  await once(bad, 'error').catch(() => {});

  for (const [route, expected] of [['/__niro/events?token=' + token, 'changed'], ['/hmr', 'hot update']]) {
    const ws = new WebSocket(origin + route, { origin: bridge.origin });
    try {
      const [message] = await once(ws, 'message');
      assert.equal(message.toString(), expected);
    } finally {
      ws.terminate();
      await once(ws, 'close');
    }
  }
});

test('adapter applies only sent notes and restores Git worktree edits independently of the index', async t => {
  const { root, source, original } = await fixture(t);
  const conversations = [];
  const model = await listen(t, async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { messages } = JSON.parse(raw);
    conversations.push(messages);
    const actions = [
      { tool: 'search', args: { query: 'font-size: 48px' } },
      { tool: 'replace', args: { path: 'app.css', before: 'font-size: 48px', after: 'font-size: 40px' } },
      { status: 'applied', summary: 'Updated desktop title size.' }
    ];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(actions[(messages.length - 2) / 2]) } }] }));
  });
  const bridge = await startBridge({ root, port: 0, extension: true, agent: 'adapter', apiUrl: model.origin, model: 'stub' });
  t.after(() => bridge.close());
  const url = new URL(bridge.extensionUrl);
  const client = api(bridge.origin, url.hash.slice(1), 'https://sample.example/docs');
  const oldIndex = git(root, ['ls-files', '--stage']).toString();
  const note = await client('notes', annotation());
  await client('reply', { id: note.id, text: 'Keep mobile sizing.' });
  await client('notes', annotation({ text: 'Fix this', targets: [] }));
  assert.equal(conversations.length, 0);
  assert.equal(await readFile(source, 'utf8'), original);
  await client('send', {});
  const state = await waitFor(async () => {
    const state = await client('state');
    return state.running ? null : state;
  });
  assert.deepEqual(state.notes.map(item => item.status), ['applied', 'skipped']);
  assert.equal(state.notes[1].summary, 'Not enough context');
  assert.equal(state.notes[0].reviewState, 'addressed');
  assert.equal(state.notes[0].sendable, false);
  await client('review', { id: note.id, state: 'resolved' });
  assert.equal((await client('state')).notes[0].reviewState, 'resolved');
  assert.equal(conversations.length, 3);
  assert.match(conversations[0][1].content, /900px and up/);
  assert.match(conversations[0][1].content, /Keep mobile sizing/);
  assert.equal(await readFile(source, 'utf8'), original.replace('48px', '40px'));
  assert.equal(git(root, ['ls-files', '--stage']).toString(), oldIndex);
  await writeFile(source, 'user changed this after Send\n');
  const conflict = await client('undo', {}, 400);
  assert.match(conflict.error, /changed outside Niro/);
  await writeFile(source, original.replace('48px', '40px'));
  await client('undo', {});
  assert.equal(await readFile(source, 'utf8'), original);
  assert.equal(await readFile(path.join(root, 'notes.md'), 'utf8'), 'independent user edit\n');
  assert.equal(git(root, ['ls-files', '--stage']).toString(), oldIndex);
  const restored = (await client('state')).notes[0];
  assert.equal(restored.status, 'undone');
  assert.equal(restored.reviewState, 'open');
  assert.equal(restored.number, note.number);
});

test('extension bundle and Markdown export work in a directory without Git', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'niro-export-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const extension = await prepareExtension(root);
  const manifest = JSON.parse(await readFile(path.join(extension, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok((await readFile(path.join(extension, 'client', 'overlay.js'), 'utf8')).includes('NiroGeometry'));
  const bridge = await startBridge({ root, port: 0, extension: true, agent: 'none' });
  t.after(() => bridge.close());
  const token = new URL(bridge.extensionUrl).hash.slice(1);
  const client = api(bridge.origin, token, 'https://sample.example/');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jVdcAAAAASUVORK5CYII=';
  const note = await client('notes', annotation({ shot: 'data:image/png;base64,' + png }));
  assert.equal((await client('state')).canRun, false);
  const bundle = await client('export', {});
  assert.match(await readFile(bundle.path, 'utf8'), /!\[Screenshot\]\(shots\//);
  assert.deepEqual(await readFile(path.join(path.dirname(bundle.path), 'shots', note.shot)), Buffer.from(png, 'base64'));
  await client('send', {}, 400);
  const otherPage = api(bridge.origin, token, 'https://sample.example/elsewhere');
  assert.deepEqual((await otherPage('state')).notes, []);
  await otherPage('reply', { id: note.id, text: 'wrong page' }, 400);
});

test('MCP stdio client completes a queued note through scoped file tools', async t => {
  const { root, source } = await fixture(t);
  const bridge = await startBridge({ root, port: 0, extension: true, agent: 'mcp' });
  t.after(() => bridge.close());
  const client = api(bridge.origin, new URL(bridge.extensionUrl).hash.slice(1), 'https://sample.example/');
  const child = spawn(process.execPath, [new URL('../bin/niro-mcp', import.meta.url).pathname, '--root', root], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.stdin.end());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  async function rpc(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const response = JSON.parse((await lines.next()).value);
    assert.equal(response.id, id);
    return response.result;
  }
  async function tool(name, args = {}) {
    const outcome = await rpc('tools/call', { name: 'niro_' + name, arguments: args });
    if (outcome.isError) return { error: outcome.content[0].text };
    return JSON.parse(outcome.content[0].text);
  }
  const init = await rpc('initialize', { protocolVersion: '2025-03-26' });
  assert.equal(init.protocolVersion, '2025-03-26');
  assert.equal((await rpc('tools/list')).tools.length, 6);
  assert.deepEqual(await tool('next'), { waiting: true });
  await client('notes', annotation());
  await client('send', {});
  const job = await waitFor(async () => {
    const result = await tool('next');
    return result.id ? result : null;
  });
  assert.match(job.prompt, /Set the desktop title/);
  assert.equal((await client('state')).notes[0].working, true);
  await client('clear', {}, 400);
  const args = { id: job.id };
  assert.match((await tool('read', { ...args, path: '../outside.css' })).error, /listed source/);
  assert.match((await tool('read', { ...args, path: 'app.css' })).content, /48px/);
  const change = await tool('replace', { ...args, path: 'app.css', before: '48px', after: '40px' });
  assert.equal(change.staged, 'app.css');
  assert.match(await readFile(source, 'utf8'), /48px/);
  assert.deepEqual(await tool('finish', { ...args, status: 'applied', summary: 'Updated title sizing.' }), { accepted: true });
  await waitFor(async () => (await client('state')).notes[0].status === 'applied');
  assert.equal((await client('state')).notes[0].working, false);
  assert.match(await readFile(source, 'utf8'), /40px/);
});

test('standalone app connects a generic project with an enabled agent and disconnects cleanly', async t => {
  const { root } = await fixture(t);
  const target = await listen(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><head><title>Fixture</title></head><body>Fixture</body></html>');
  });
  const app = await startApp();
  t.after(() => app.close());
  const markup = await (await fetch(app.origin)).text();
  const token = /name="niro-session" content="([^"]+)"/.exec(markup)[1];
  const call = async (method, data, expected = 200, headers = {}) => {
    const response = await fetch(app.origin + '/api/session', {
      method,
      headers: { 'x-niro-session': token, ...(data ? { 'content-type': 'application/json' } : {}), ...headers },
      ...(data ? { body: JSON.stringify(data) } : {})
    });
    assert.equal(response.status, expected);
    return response.json();
  };
  const settings = { root: pathToFileURL(root).href, target: target.origin, agent: 'mcp', model: '', extension: false, vision: false };
  assert.equal((await call('GET')).session, null);
  await call('POST', settings, 403, { origin: target.origin });
  await call('POST', { ...settings, target: 'https://example.com' }, 400);
  const missing = path.join(root, 'missing');
  assert.equal((await call('POST', { ...settings, root: missing }, 400)).error, 'Project directory not found at ' + missing);
  const { session } = await call('POST', settings, 201);
  assert.equal(session.root, root);
  assert.equal(session.target, target.origin);
  assert.equal(session.agent, 'mcp');
  assert.ok(session.mcpCommand.command.endsWith('/niro-mcp'));
  const proxyMarkup = await (await fetch(session.proxyUrl)).text();
  assert.match(proxyMarkup, /<title>Fixture<\/title>/);
  const bootstrap = JSON.parse(Buffer.from(/data-niro="([^"]+)"/.exec(proxyMarkup)[1], 'base64url').toString());
  const client = api(session.proxyUrl, bootstrap.token, target.origin + '/');
  assert.equal((await client('state')).canRun, true);
  await client('notes', annotation());
  assert.equal((await client('state')).notes[0].status, 'draft');
  await call('POST', settings, 409);
  assert.equal((await call('DELETE')).session, null);
  await assert.rejects(fetch(session.proxyUrl));
});

test('project configuration resolves copied folder paths and identifies files', async t => {
  const { root } = await fixture(t);
  const child = path.join(root, 'My project');
  await import('node:fs/promises').then(fs => fs.mkdir(child));
  const config = { extension: true, agent: 'none' };
  for (const value of ['My project', '"' + child + '"', child.replaceAll(' ', '\\ '), pathToFileURL(child).href]) {
    const result = await projectConfig({ ...config, root: value }, { base: root });
    assert.equal(result.root, child);
  }
  await assert.rejects(projectConfig({ ...config, root: path.join(root, 'app.css') }), /project path points to a file/);
});

test('manual review clears send eligibility and preserves the original note number across restart', async t => {
  const { root } = await fixture(t);
  const config = { root, port: 0, extension: true, agent: 'mcp' };
  const page = 'https://sample.example/review';
  let bridge = await startBridge(config);
  t.after(() => bridge?.close());
  const connect = () => api(bridge.origin, new URL(bridge.extensionUrl).hash.slice(1), page);
  let client = connect();
  const first = await client('notes', annotation());
  const stroke = [{ x: 12, y: 20 }, { x: 22, y: 20 }];
  const second = await client('notes', annotation({ kind: 'underline', stroke, color: 'blue' }));
  assert.equal(first.number, 1);
  assert.equal(second.number, 2);
  await client('review', { id: second.id, state: 'resolved' }, 400);
  await client('review', { id: second.id, state: 'addressed' });
  await client('review', { id: second.id, state: 'resolved' });
  await client('delete', { id: first.id });
  await client('send', {}, 400);
  await bridge.close();
  bridge = await startBridge(config);
  client = connect();
  let [note] = (await client('state')).notes;
  assert.equal(note.number, 2);
  assert.equal(note.reviewState, 'resolved');
  assert.equal(note.sendable, false);
  assert.deepEqual(note.stroke, stroke);
  assert.equal(note.color, 'blue');
  await client('review', { id: note.id, state: 'addressed' });
  [note] = (await client('state')).notes;
  assert.equal(note.reviewState, 'addressed');
  await client('reply', { id: note.id, text: 'Needs another pass.' });
  [note] = (await client('state')).notes;
  assert.equal(note.reviewState, 'open');
  assert.equal(note.sendable, true);
  assert.equal((await client('notes', annotation())).number, 3);
});

test('background notes reach the agent and page clear preserves other pages and numbering', async t => {
  const { root } = await fixture(t);
  const bridge = await startBridge({ root, port: 0, extension: true, agent: 'mcp' });
  t.after(() => bridge.close());
  const token = new URL(bridge.extensionUrl).hash.slice(1);
  const a = api(bridge.origin, token, 'https://example.test/a');
  const b = api(bridge.origin, token, 'https://example.test/b');
  await a('notes', annotation({ kind: 'background', targets: [] }), 400);
  const note = await a('notes', annotation({
    kind: 'background', text: 'Use a quiet grey background.',
    targets: [{ selector: '.panel', backgroundColor: 'rgb(255, 255, 255)', backgroundImage: false }]
  }));
  assert.equal(note.targets[0].backgroundColor, 'rgb(255, 255, 255)');
  assert.equal((await a('state')).notes[0].sendable, true);
  const result = await a('export', {});
  const report = await readFile(result.path, 'utf8');
  assert.match(report, /Annotation: background/);
  assert.match(report, /background surface/);
  assert.match(report, /"selector": "\.panel"/);
  await b('notes', annotation());
  assert.equal((await a('clear', {})).count, 1);
  assert.deepEqual((await a('state')).notes, []);
  assert.equal((await b('state')).notes.length, 1);
  assert.equal((await a('notes', annotation())).number, 2);
});

test('project queue lists and sends pending annotations across pages in one batch', async t => {
  const { root } = await fixture(t);
  const bridge = await startBridge({ root, port: 0, extension: true, agent: 'mcp' });
  t.after(() => bridge.close());
  const extToken = new URL(bridge.extensionUrl).hash.slice(1);
  const queueUrl = new URL(bridge.queueUrl);
  const queueHeaders = { authorization: 'Bearer ' + queueUrl.hash.slice(1) };
  const a = api(bridge.origin, extToken, 'https://example.test/a');
  const b = api(bridge.origin, extToken, 'https://example.test/b');
  await a('notes', annotation({ targets: [] }));
  await b('notes', annotation({ targets: [] }));
  const addressed = await b('notes', annotation({ targets: [] }));
  await b('review', { id: addressed.id, state: 'addressed' });
  assert.match(await (await fetch(queueUrl)).text(), /All pending/);
  const stateUrl = bridge.origin + '/__niro/queue-state';
  assert.equal((await fetch(stateUrl)).status, 401);
  assert.equal((await fetch(stateUrl, { headers: { authorization: 'Bearer ' + extToken } })).status, 404);
  const pending = await (await fetch(stateUrl, { headers: queueHeaders })).json();
  assert.deepEqual(pending.notes.map(note => note.page), ['https://example.test/a', 'https://example.test/b']);
  assert.equal((await fetch(bridge.origin + '/__niro/state', { headers: queueHeaders })).status, 404);
  const result = await fetch(bridge.origin + '/__niro/send-all', { method: 'POST', headers: queueHeaders });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).count, 2);
  await waitFor(() => !bridge.running());
  assert.equal((await a('state')).notes[0].status, 'skipped');
  assert.equal((await b('state')).notes[0].status, 'skipped');
  assert.equal((await b('state')).notes[1].reviewState, 'addressed');
  assert.deepEqual((await (await fetch(stateUrl, { headers: queueHeaders })).json()).notes, []);
});
