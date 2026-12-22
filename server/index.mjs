import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createProxy } from './proxy.mjs';
import { atomic, createStore } from './store.mjs';
import { createQueue } from './queue.mjs';
import { agentSettings, endpointPresets, installed } from './config.mjs';
import { addNote, annotationRevision, canSendNote, clearNotes, pageId, reviewState, updateNote } from './annotations.mjs';
import { exportNotes } from './export.mjs';
import { detectBreakpoints, layoutFor } from './breakpoints.mjs';
import { createWorkspace, repository } from './snapshots.mjs';

const prefix = '/__niro/';
// Agents that reach notes through bin/niro-mcp: a harness the user runs, or Claude Code run by Niro.
const mcpAgents = new Set(['mcp', 'builtin']);
const mcpBinary = fileURLToPath(new URL('../bin/niro-mcp', import.meta.url));
const assetNames = new Set(['dom.js', 'geometry.js', 'overlay.js']);
const token = () => randomBytes(32).toString('base64url');
function equals(a, b) {
  return typeof a === 'string' && Buffer.byteLength(a) === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(data));
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Error('Send JSON data.');
  let total = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > 6_000_000) {
      req.resume();
      throw new Error('The request exceeds the size limit.');
    }
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks));
    if (input && typeof input === 'object' && !Array.isArray(input)) return input;
  } catch { /* Use the same response for invalid request bodies. */ }
  throw new Error('Send a JSON object.');
}

export async function startBridge(config) {
  const { root, target, port, extension } = config;
  const devToken = token(), extensionToken = token(), mcpToken = token();
  const store = await createStore(root);
  const pageOrigin = target?.origin;
  const isRepo = repository(root);
  // Agent settings can change while the bridge runs (from the in-page Agent panel); the queue reads
  // this object on every note.
  const runtime = { ...config, canRun: config.agent !== 'none' && isRepo };
  const keyId = settings => settings.agent + ' ' + (settings.apiUrl || '');
  const savedKeys = new Map(config.apiKey ? [[keyId(config), config.apiKey]] : []);
  let origin;
  let breakpointCache;
  let breakpointTime = 0;
  function breakpoints() {
    if (!breakpointCache || Date.now() - breakpointTime >= 5000) {
      breakpointTime = Date.now();
      breakpointCache = detectBreakpoints(isRepo ? createWorkspace(root) : null);
    }
    return breakpointCache;
  }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  function broadcast() {
    for (const socket of wss.clients) if (socket.readyState === 1) socket.send('changed');
  }
  const mcpServer = { command: process.execPath, args: [mcpBinary, '--root', root] };
  runtime.mcpServer = mcpServer;
  const queue = await createQueue(root, store, runtime, broadcast);
  const bootstrap = target && Buffer.from(JSON.stringify({ token: devToken, target: pageOrigin })).toString('base64url');
  const proxy = target && createProxy(target, bootstrap);
  const fonts = new Map(await Promise.all(['sans', 'mono'].map(async name => [
    'fonts/' + name + '.woff2', await readFile(new URL('../client/fonts/' + name + '.woff2', import.meta.url))
  ])));
  const assets = new Map(await Promise.all([...assetNames].map(async name => [
    name, await readFile(new URL('../client/' + name, import.meta.url))
  ])));

  function scope(req) {
    const supplied = req.headers.authorization?.replace(/^Bearer /, '');
    const source = req.headers.origin;
    if (target && source === origin && equals(supplied, devToken)) return 'dev';
    if (target && !source && equals(supplied, devToken)) return 'dev';
    if (extension && (!source || /^chrome-extension:\/\/[a-p]{32}$/.test(source)) && equals(supplied, extensionToken)) return 'extension';
    if (!source && equals(supplied, mcpToken) && mcpAgents.has(runtime.agent)) return 'mcp';
    return null;
  }
  function allowedPage(raw, access) {
    const page = pageId(raw);
    if (access === 'dev' && new URL(page).origin !== pageOrigin) throw new Error('This page is outside the dev server.');
    return page;
  }

  const server = http.createServer(async (req, res) => {
    if (!origin || req.headers.host !== new URL(origin).host || !req.url?.startsWith('/') || req.url.startsWith('//')) return json(res, 421, { error: 'Use the local Niro URL.' });
    const url = new URL(req.url, origin);
    if (!req.url.startsWith(prefix)) {
      if (proxy) return proxy.handle(req, res);
      return json(res, 404, { error: 'Open a page and activate Niro from the Chrome toolbar.' });
    }
    const action = url.pathname.slice(prefix.length);
    if (req.method === 'GET' && proxy && fonts.has(action)) {
      res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'max-age=86400', 'x-content-type-options': 'nosniff' });
      return res.end(fonts.get(action));
    }
    if (req.method === 'GET' && proxy && assets.has(action)) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(assets.get(action));
    }
    const access = scope(req);
    if (!access) return json(res, 401, { error: 'Connect to the local Niro bridge again.' });
    try {
      if (access === 'mcp') {
        if (req.method !== 'POST' || action !== 'mcp') return json(res, 404, { error: 'Unknown operation.' });
        const input = await body(req);
        return json(res, 200, await queue.mcp(input.action, input.args || {}));
      }
      if (req.method === 'GET' && action === 'queue-state') {
        const notes = store.read().notes.filter(note => canSendNote(note));
        return json(res, 200, {
          notes: notes.map(note => ({
            id: note.id, revision: annotationRevision(note), page: note.page, number: note.number,
            kind: note.kind, thread: note.thread.map(message => message.text)
          })),
          canRun: runtime.canRun, running: running()
        });
      }
      if (req.method === 'POST' && action === 'send-all') {
        const input = await body(req);
        return json(res, 200, { count: await queue.send(null, input.approved) });
      }
      if (action === 'agent' && req.method === 'GET') return json(res, 200, await agentInfo());
      if (action === 'agent' && req.method === 'POST') {
        if (running()) throw new Error('Wait for the current batch to finish before changing the agent.');
        const input = await body(req);
        // The page shares its JavaScript with the app being annotated, so a key never comes from
        // here: any script on the page could send one and route notes to an account it controls.
        // Keys come only from the terminal (niro --app, NIRO_API_KEY, ANTHROPIC_API_KEY).
        const next = await agentSettings({ ...input, apiKey: undefined }, root, { presetsOnly: true });
        // A saved key is reused only for the agent and endpoint it was entered for.
        next.apiKey = savedKeys.get(keyId(next));
        if (next.agent === 'adapter' && !next.apiKey && next.apiUrl !== endpointPresets.ollama) {
          throw new Error('Enter the API key for this endpoint with niro --app, or set NIRO_API_KEY.');
        }
        Object.assign(runtime, next, { canRun: next.agent !== 'none' && isRepo });
        if (mcpAgents.has(runtime.agent)) await writeBridgeFile();
        console.log('[niro] agent set to ' + runtime.agent + (runtime.model ? ' (' + runtime.model + ')' : ''));
        broadcast();
        return json(res, 200, await agentInfo());
      }
      if (req.method === 'GET' && action === 'state') {
        const page = allowedPage(url.searchParams.get('page'), access);
        const notes = store.read().notes.filter(note => note.page === page);
        const widths = await breakpoints();
        return json(res, 200, {
          notes: notes.map(note => ({
            ...note, layout: layoutFor(note.viewport, widths), reviewState: reviewState(note), sendable: canSendNote(note), working: queue.isWorking(note.id)
          })),
          undo: store.read().batches.some(batch => batch.status !== 'undone' && batch.files.length),
          running: running(),
          canRun: runtime.canRun, agent: runtime.agent
        });
      }
      if (req.method === 'GET' && action === 'shot') {
        const page = allowedPage(url.searchParams.get('page'), access);
        const name = url.searchParams.get('name');
        if (!store.read().notes.some(note => note.page === page && note.shot === name)) return json(res, 404, { error: 'Screenshot unavailable.' });
        const bytes = await store.shot(name);
        return json(res, 200, { data: 'data:image/' + (name.endsWith('.png') ? 'png' : 'jpeg') + ';base64,' + bytes.toString('base64') });
      }
      if (req.method !== 'POST') return json(res, 404, { error: 'Unknown operation.' });
      const input = await body(req);
      const page = allowedPage(input.page, access);
      let result = { ok: true };
      if (action === 'notes') {
        result = await addNote(store, page, input);
        broadcast();
      } else if (['reply', 'delete', 'review'].includes(action)) {
        result = await updateNote(store, page, input, action) || result;
        broadcast();
      } else if (action === 'clear') {
        result = await clearNotes(store, page);
        broadcast();
      } else if (action === 'send') {
        await queue.send(page);
      } else if (action === 'undo') {
        await queue.undo();
      } else if (action === 'export') {
        const notes = store.read().notes.filter(note => note.page === page);
        if (!notes.length) throw new Error('Add a note before exporting.');
        result = { path: await exportNotes(store, notes, await breakpoints()) };
      } else {
        return json(res, 404, { error: 'Unknown operation.' });
      }
      return json(res, 200, result);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }
  });
  const upgrades = new Set();
  server.on('upgrade', (req, socket, head) => {
    upgrades.add(socket);
    socket.once('close', () => upgrades.delete(socket));
    if (!origin || req.headers.host !== new URL(origin).host || !req.url?.startsWith('/') || req.url.startsWith('//')) return socket.destroy();
    const url = new URL(req.url, origin);
    if (url.pathname !== prefix + 'events') return proxy && !url.pathname.startsWith(prefix) ? proxy.upgrade(req, socket, head) : socket.destroy();
    if (req.headers.origin !== origin || !target || !equals(url.searchParams.get('token'), devToken)) return socket.destroy();
    wss.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => ws.terminate());
      ws.send('changed');
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  const running = () => store.read().batches.some(batch => ['queued', 'running'].includes(batch.status));
  async function writeBridgeFile() {
    await atomic(path.join(store.dir, 'bridge.json'), JSON.stringify({ origin, token: mcpToken }));
  }
  async function agentInfo() {
    const preset = Object.entries(endpointPresets).find(([, url]) => url === runtime.apiUrl)?.[0] || null;
    return {
      agent: runtime.agent, model: runtime.model || null, effort: runtime.effort || null, preset,
      customEndpoint: runtime.agent === 'adapter' && !preset, hasKey: Boolean(runtime.apiKey),
      // Which choices in the page panel already have a key from the terminal. Never the key itself.
      keys: {
        anthropic: savedKeys.has(keyId({ agent: 'anthropic' })),
        ...Object.fromEntries(Object.entries(endpointPresets).map(([name, apiUrl]) => [name, savedKeys.has(keyId({ agent: 'adapter', apiUrl }))]))
      },
      git: isRepo, installed: await installed(), canRun: runtime.canRun,
      mcp: { mcpServers: { niro: { command: mcpBinary, args: ['--root', root] } } }
    };
  }
  function close() {
    for (const socket of wss.clients) socket.terminate();
    for (const socket of upgrades) socket.destroy();
    wss.close();
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  }
  try {
    if (mcpAgents.has(runtime.agent)) await writeBridgeFile();
  } catch (error) {
    await close();
    throw error;
  }
  return {
    origin,
    extensionUrl: extension && origin + '/#' + extensionToken,
    running, close
  };
}
