import { access, realpath, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repository } from './snapshots.mjs';

const modes = new Set(['builtin', 'anthropic', 'adapter', 'opencode', 'mcp', 'none']);
const efforts = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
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

async function resolveDirectory(input, base) {
  let value = input?.trim() || base;
  if (value.length > 1 && ['"', "'"].includes(value[0]) && value[0] === value.at(-1)) {
    value = value.slice(1, -1);
  } else if (path.sep === '/') {
    value = value.replace(/\\([ \t])/g, '$1');
  }
  if (/^file:/i.test(value)) {
    try { value = fileURLToPath(value); }
    catch { throw new Error('Enter a local file URL for the project directory.'); }
  } else if (value === '~' || value.startsWith('~/')) {
    value = path.join(os.homedir(), value.slice(2));
  }
  const attempted = path.resolve(base, value);
  let directory, info;
  try {
    directory = await realpath(attempted);
    info = await stat(directory);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw new Error('Project directory not found at ' + attempted);
    if (['EACCES', 'EPERM'].includes(error.code)) throw new Error('Niro cannot access the project directory at ' + attempted);
    throw new Error('Could not open the project directory at ' + attempted + (error.code ? ' (' + error.code + ')' : ''));
  }
  if (!info.isDirectory()) throw new Error('The project path points to a file: ' + attempted);
  return directory;
}

/** Hosted endpoints the in-page agent panel may choose. Any other URL comes from the CLI or launcher. */
export const endpointPresets = Object.freeze({
  openai: 'https://api.openai.com/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  ollama: 'http://127.0.0.1:11434/v1/chat/completions'
});

export async function installed() {
  const [claude, opencode] = await Promise.all([executable('claude'), executable('opencode')]);
  return { builtin: claude, opencode };
}

/**
 * Validate an agent choice for a project root. `presetsOnly` limits endpoint URLs to
 * endpointPresets, for changes that arrive from the page rather than the terminal.
 */
export async function agentSettings(input, root, { presetsOnly = false } = {}) {
  const agent = input.agent;
  if (!modes.has(agent)) throw new Error('Choose a supported agent.');
  if (agent !== 'none' && !repository(root)) throw new Error('Source editing requires the root of a Git checkout. Run git init in the project, or keep Export only.');
  const command = { builtin: 'claude', opencode: 'opencode' }[agent];
  if (command && !await executable(command)) throw new Error('Install ' + command + ' and add it to PATH, or choose a different agent.');
  const model = (typeof input.model === 'string' && input.model.trim()) || undefined;
  const apiKey = (typeof input.apiKey === 'string' && input.apiKey.trim()) || undefined;
  let apiUrl;
  if (agent === 'adapter') {
    apiUrl = presetsOnly ? endpointPresets[input.preset] : input.apiUrl;
    if (!apiUrl) throw new Error(presetsOnly ? 'Choose OpenAI, OpenRouter or Ollama. Use niro --app for a custom endpoint.' : 'Enter the endpoint URL.');
    if (!model) throw new Error('Enter the model name for this endpoint.');
  }
  const effort = efforts.has(input.effort) ? input.effort : undefined;
  return { agent, model, apiKey, apiUrl, effort };
}

export async function projectConfig(input, { base = process.cwd() } = {}) {
  const agent = input.agent || process.env.NIRO_AGENT || (input.target ? 'builtin' : 'none');
  if (!modes.has(agent)) throw new Error('Choose a supported agent.');
  if (!input.target && !input.extension) throw new Error('Enter a dev server URL or enable the Chrome extension.');
  const target = input.target ? parseTarget(input.target) : null;
  const root = await resolveDirectory(input.root, base);
  if (agent !== 'none' && !repository(root)) throw new Error('Source editing requires the root of a Git checkout. Choose Export only to use another folder.');
  const command = { builtin: 'claude', opencode: 'opencode' }[agent];
  if (command && !await executable(command)) throw new Error('Install ' + command + ' and add it to PATH, or choose a different agent.');
  const model = input.model || process.env.NIRO_MODEL;
  // Keys typed in the launcher live only in this process's memory; nothing writes them to disk.
  // Without one, the Anthropic SDK falls back to ANTHROPIC_API_KEY or an `ant auth login` profile.
  const apiKey = (typeof input.apiKey === 'string' && input.apiKey.trim()) || (agent === 'adapter' ? process.env.NIRO_API_KEY : undefined);
  let apiUrl;
  if (agent === 'adapter') {
    const rawUrl = (typeof input.apiUrl === 'string' && input.apiUrl.trim()) || process.env.NIRO_API_URL;
    if (!rawUrl || !model) throw new Error('Enter the endpoint URL and model, or set NIRO_API_URL and NIRO_MODEL before launching Niro.');
    const url = parseUrl(rawUrl, 'Enter a valid endpoint URL.');
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname))) || url.username || url.password) {
      throw new Error('Use HTTPS for a hosted model endpoint, or HTTP for a loopback service.');
    }
    apiUrl = url.href;
  }
  const effort = efforts.has(input.effort) ? input.effort : undefined;
  return { root, target, agent, model, apiUrl, apiKey, effort, port: input.port, extension: input.extension, vision: input.vision };
}
