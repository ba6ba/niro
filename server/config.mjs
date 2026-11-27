import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repository } from './snapshots.mjs';

const modes = new Set(['builtin', 'adapter', 'opencode', 'mcp', 'none']);
export const loopback = host => ['127.0.0.1', '[::1]', 'localhost'].includes(host);

function parseUrl(value, message) {
  try { return new URL(value); } catch { throw new Error(message); }
}

export function parseTarget(value) {
  const message = 'Enter a local dev server origin, such as http://127.0.0.1:3000.';
  const url = parseUrl(value, message);
  if (!['http:', 'https:'].includes(url.protocol) || !loopback(url.hostname) || url.username
    || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error(message);
  return url;
}

async function executable(command) {
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const file = path.join(dir, command);
    try {
      await access(file, constants.X_OK);
      if ((await stat(file)).isFile()) return true;
    } catch { /* Check the next PATH entry. */ }
  }
  return false;
}

export async function projectConfig(input) {
  const agent = input.agent || process.env.NIRO_AGENT || (input.target ? 'builtin' : 'none');
  if (!modes.has(agent)) throw new Error('Choose a supported agent.');
  if (!input.target && !input.extension) throw new Error('Enter a dev server URL or enable the Chrome extension.');
  const target = input.target ? parseTarget(input.target) : null;
  const folder = input.root?.startsWith('~/') ? path.join(os.homedir(), input.root.slice(2)) : input.root;
  let root;
  try {
    root = await realpath(folder || process.cwd());
    if (!(await stat(root)).isDirectory()) throw new Error();
  } catch { throw new Error('Choose an existing project directory.'); }
  if (agent !== 'none' && !repository(root)) throw new Error('Source editing requires the root of a Git checkout. Choose Export only to use another folder.');
  const command = { builtin: 'claude', opencode: 'opencode' }[agent];
  if (command && !await executable(command)) throw new Error('Install ' + command + ' and add it to PATH, or choose a different agent.');
  const model = input.model || process.env.NIRO_MODEL;
  const apiKey = process.env.NIRO_API_KEY;
  let apiUrl;
  if (agent === 'adapter') {
    if (!process.env.NIRO_API_URL || !model) throw new Error('Set NIRO_API_URL and NIRO_MODEL before launching Niro, or enter a model here.');
    const url = parseUrl(process.env.NIRO_API_URL, 'Enter a valid NIRO_API_URL.');
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname))) || url.username || url.password) {
      throw new Error('Use HTTPS for a hosted model endpoint, or HTTP for a loopback service.');
    }
    apiUrl = url.href;
  }
  return { root, target, agent, model, apiUrl, apiKey, port: input.port, extension: input.extension, vision: input.vision };
}
