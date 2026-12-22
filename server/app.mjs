import http from 'node:http';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { projectConfig } from './config.mjs';
import { startBridge } from './index.mjs';
import { prepareExtension } from './extension.mjs';

const files = {
  '/': ['index.html', 'text/html'],
  '/app.css': ['app.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript']
};
const mcp = fileURLToPath(new URL('../bin/niro-mcp', import.meta.url));

async function settings(req) {
  if (req.headers['content-type'] !== 'application/json') throw new Error('Send JSON settings.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 8192) {
      req.resume();
      throw new Error('Session settings are too large.');
    }
    chunks.push(chunk);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks)); } catch { throw new Error('Send valid JSON settings.'); }
  if (typeof input?.root !== 'string' || !input.root.trim() || typeof input.target !== 'string'
    || typeof input.agent !== 'string' || !input.agent || typeof input.model !== 'string'
    || typeof input.extension !== 'boolean' || typeof input.vision !== 'boolean') {
    throw new Error('Enter a project directory, connection, and agent.');
  }
  for (const key of ['apiKey', 'apiUrl', 'effort']) {
    if (input[key] !== undefined && typeof input[key] !== 'string') throw new Error('Enter the agent settings as text.');
  }
  // The API key stays in this process's memory for the session and is never sent back to the page.
  return {
    root: input.root.trim(), target: input.target.trim(), agent: input.agent, model: input.model.trim(),
    extension: input.extension, vision: input.vision, apiKey: input.apiKey?.trim(), apiUrl: input.apiUrl?.trim(),
    effort: input.effort, port: 0
  };
}

export async function startApp(port = 0) {
  const token = randomBytes(32).toString('base64url');
  const assets = {};
  for (const [route, [file, type]] of Object.entries(files)) {
    let content = await readFile(new URL('../app/' + file, import.meta.url), 'utf8');
    if (route === '/') content = content.replace('APP_SESSION_TOKEN', token);
    assets[route] = { content, type };
  }
  let origin, session, changing = false;
  const status = () => session ? { ...session.info, running: session.bridge.running() } : null;
  function respond(res, code, data) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if (!origin || req.headers.host !== new URL(origin).host) return respond(res, 421, { error: 'Use the local Niro address.' });
    if (req.method === 'GET' && Object.hasOwn(assets, req.url)) {
      const { type, content } = assets[req.url];
      res.writeHead(200, { 'content-type': type + '; charset=utf-8' });
      return res.end(content);
    }
    if (req.url === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    if (req.url !== '/api/session') return respond(res, 404, { error: 'Unknown operation.' });
    if (req.headers['x-niro-session'] !== token || (req.headers.origin && req.headers.origin !== origin)) {
      return respond(res, 403, { error: 'Open Niro directly in this browser.' });
    }
    if (req.method === 'GET') return respond(res, 200, { session: status() });
    if (!['POST', 'DELETE'].includes(req.method)) return respond(res, 405, { error: 'Unknown operation.' });
    if (changing) return respond(res, 409, { error: 'Wait for the current session change to finish.' });
    changing = true;
    try {
      if (req.method === 'DELETE') {
        if (session?.bridge.running()) return respond(res, 409, { error: 'Wait for the current annotation batch to finish.' });
        await session?.bridge.close();
        session = null;
        return respond(res, 200, { session: null });
      }
      if (session) return respond(res, 409, { error: 'Disconnect the current session before starting another.' });
      const config = await projectConfig(await settings(req), { base: os.homedir() });
      if (config.target) {
        if (config.target.port === new URL(origin).port) throw new Error('Enter your dev server URL. This port belongs to Niro.');
        try {
          const response = await fetch(config.target, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(2500) });
          await response.body?.cancel();
        } catch { throw new Error('Could not reach ' + config.target.origin + '. Start the dev server and try again.'); }
      }
      const extensionFolder = config.extension ? await prepareExtension(config.root) : null;
      const bridge = await startBridge(config);
      const info = {
        root: config.root, target: config.target?.origin || null, agent: config.agent, model: config.model || null,
        proxyUrl: config.target ? bridge.origin : null, extensionUrl: bridge.extensionUrl || null,
        extensionFolder, mcpCommand: config.agent === 'mcp' ? { command: mcp, args: ['--root', config.root] } : null
      };
      session = { bridge, info };
      return respond(res, 201, { session: status() });
    } catch (error) {
      return respond(res, 400, { error: error.message });
    } finally {
      changing = false;
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin,
    async close() {
      server.closeAllConnections();
      await Promise.all([new Promise(resolve => server.close(resolve)), session?.bridge.close()]);
    }
  };
}
