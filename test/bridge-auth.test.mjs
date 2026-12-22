import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { startBridge } from '../server/index.mjs';
import { repo } from './helpers/fixtures.mjs';

async function devServer(t) {
  const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<head></head>ok'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return new URL('http://127.0.0.1:' + server.address().port);
}

async function bridge(t, overrides = {}) {
  const root = await repo(t, { 'a.css': '.a{}' });
  const started = await startBridge({ root, target: await devServer(t), agent: 'mcp', port: 0, extension: true, ...overrides });
  t.after(() => started.close());
  return { root, bridge: started };
}

/** Raw request so the Host and Origin headers can be forged, which fetch does not allow. */
function request(origin, pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(origin);
    // Pass the path through untouched so dot segments reach the server as sent.
    const req = http.request({ hostname, port, path: pathname, method, headers }, res => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function devToken(origin) {
  const html = (await request(origin, '/')).body;
  return JSON.parse(Buffer.from(/data-niro="([^"]+)"/.exec(html)[1], 'base64url').toString()).token;
}

test('the bridge rejects forged hosts, missing tokens and foreign origins', async t => {
  const { bridge: { origin } } = await bridge(t);
  const token = await devToken(origin);
  const state = '/__niro/state?page=' + encodeURIComponent('http://127.0.0.1:1/');
  assert.equal((await request(origin, '/', { headers: { host: 'evil.test' } })).status, 421, 'DNS rebinding hosts are refused');
  assert.equal((await request(origin, state)).status, 401);
  assert.equal((await request(origin, state, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await request(origin, state, { headers: { authorization: 'Bearer ' + token, origin: 'http://evil.test' } })).status, 401);
  assert.equal((await request(origin, state, { headers: { authorization: 'Bearer ' + token, origin } })).status, 400, 'authorised, but the page is outside the dev server');
});

test('scripts are served only from the allow-list and request bodies are checked', async t => {
  const { bridge: { origin } } = await bridge(t);
  const token = await devToken(origin);
  assert.equal((await request(origin, '/__niro/overlay.js')).status, 200);
  assert.equal((await request(origin, '/__niro/../server/index.mjs')).status, 401);
  assert.equal((await request(origin, '/__niro/queue.mjs')).status, 401);
  const post = (headers, body) => request(origin, '/__niro/notes', { method: 'POST', headers: { authorization: 'Bearer ' + token, ...headers }, body });
  assert.match((await post({ 'content-type': 'text/plain' }, '{}')).body, /Send JSON data/);
  assert.match((await post({ 'content-type': 'application/json' }, '[1]')).body, /Send a JSON object/);
  assert.match((await post({ 'content-type': 'application/json' }, 'x'.repeat(6_000_001))).body, /size limit/);
});

test('the MCP token works only on the MCP endpoint, and the extension token only from an extension', async t => {
  const { root, bridge: { origin, extensionUrl } } = await bridge(t);
  const { token } = JSON.parse(await readFile(path.join(root, '.niro', 'bridge.json'), 'utf8'));
  const extensionToken = new URL(extensionUrl).hash.slice(1);
  const page = encodeURIComponent('https://deployed.example/');
  assert.equal((await request(origin, '/__niro/state?page=' + page, { headers: { authorization: 'Bearer ' + token } })).status, 404);
  const mcp = await request(origin, '/__niro/mcp', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'next' })
  });
  assert.deepEqual(JSON.parse(mcp.body), { waiting: true });
  const extensionOrigin = 'chrome-extension://' + 'a'.repeat(32);
  assert.equal((await request(origin, '/__niro/state?page=' + page, { headers: { authorization: 'Bearer ' + extensionToken, origin: extensionOrigin } })).status, 200);
  assert.equal((await request(origin, '/__niro/state?page=' + page, { headers: { authorization: 'Bearer ' + extensionToken, origin: 'https://deployed.example' } })).status, 401);
});

test('the agent can be switched from the page, limited to known endpoints', async t => {
  const { bridge: { origin, extensionUrl } } = await bridge(t, { agent: 'none' });
  const headers = { authorization: 'Bearer ' + new URL(extensionUrl).hash.slice(1), origin: 'chrome-extension://' + 'a'.repeat(32), 'content-type': 'application/json' };
  const read = JSON.parse((await request(origin, '/__niro/agent', { headers })).body);
  assert.equal(read.agent, 'none');
  assert.equal(read.git, true);
  const post = body => request(origin, '/__niro/agent', { method: 'POST', headers, body: JSON.stringify(body) });
  const custom = await post({ agent: 'adapter', apiUrl: 'https://attacker.example/v1', model: 'm' });
  assert.equal(custom.status, 400);
  const saved = JSON.parse((await post({ agent: 'adapter', preset: 'ollama', model: 'qwen' })).body);
  assert.equal(saved.agent, 'adapter');
  assert.equal(saved.preset, 'ollama');
  assert.equal(saved.canRun, true);
  assert.equal('apiKey' in saved, false);
  const state = JSON.parse((await request(origin, '/__niro/state?page=' + encodeURIComponent('https://deployed.example/'), { headers })).body);
  assert.equal(state.agent, 'adapter');
  assert.equal(state.canRun, true);
});

test('the page cannot supply an API key, and terminal keys stay with their endpoint', async t => {
  const { bridge: { origin } } = await bridge(t, { agent: 'anthropic', apiKey: 'terminal-key' });
  const headers = { authorization: 'Bearer ' + await devToken(origin), origin, 'content-type': 'application/json' };
  const post = body => request(origin, '/__niro/agent', { method: 'POST', headers, body: JSON.stringify(body) });
  const info = JSON.parse((await request(origin, '/__niro/agent', { headers })).body);
  assert.equal(info.keys.anthropic, true);
  assert.equal(info.keys.openrouter, false);
  assert.equal(JSON.stringify(info).includes('terminal-key'), false, 'the key is never sent to the page');
  const planted = await post({ agent: 'adapter', preset: 'openrouter', model: 'm', apiKey: 'page-key' });
  assert.equal(planted.status, 400, 'a key from the page is ignored, so a hosted preset has none');
  assert.match(JSON.parse(planted.body).error, /niro --app/);
  const back = JSON.parse((await post({ agent: 'anthropic', model: 'claude-opus-5-5', apiKey: 'page-key' })).body);
  assert.equal(back.hasKey, true, 'switching back restores the terminal key');
});

test('a key sent from the page is never stored', async t => {
  const { bridge: { origin } } = await bridge(t, { agent: 'none' });
  const headers = { authorization: 'Bearer ' + await devToken(origin), origin, 'content-type': 'application/json' };
  const saved = JSON.parse((await request(origin, '/__niro/agent', {
    method: 'POST', headers, body: JSON.stringify({ agent: 'anthropic', model: 'claude-opus-5-5', apiKey: 'page-key' })
  })).body);
  assert.equal(saved.agent, 'anthropic');
  assert.equal(saved.hasKey, false);
  assert.equal(saved.keys.anthropic, false);
});
