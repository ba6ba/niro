// The agent run loop. Providers only turn a transcript into the next answer; this loop owns
// decoding, tool dispatch through the scoped workspace, and the turn and context limits.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as adapter from './adapter.mjs';
import * as builtin from './builtin.mjs';
import * as opencode from './opencode.mjs';
import { decode, finalStatuses, protocol } from './protocol.mjs';

export const providers = { adapter, builtin, opencode };
export const turnLimit = 18;
export const contextLimit = 100_000;

export function providerFor(agent) {
  if (!Object.hasOwn(providers, agent)) throw new Error('The ' + agent + ' agent does not run through the chat loop.');
  return providers[agent];
}

export function initialMessages(config, prompt, image) {
  const content = config.agent === 'adapter' && image && config.vision
    ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: image } }]
    : prompt;
  return [{ role: 'system', content: protocol }, { role: 'user', content }];
}

function contextLength(messages, prompt) {
  return messages.reduce((total, item) => total + (typeof item.content === 'string' ? item.content.length : prompt.length), 0);
}

/**
 * Run one note to a final status.
 * @param {object} config  Resolved project config (agent, model, apiUrl, apiKey, vision).
 * @param {string} prompt  The note prompt from notePrompt().
 * @param {{tool: Function}} workspace  Scoped file workspace from createWorkspace().
 * @param {string} [image] Screenshot data URL, sent only to vision adapters.
 * @param {object} [provider] Override for tests.
 * @returns {Promise<{status: 'applied'|'skipped', summary?: string}>}
 */
export async function runAgent(config, prompt, workspace, image, provider = providerFor(config.agent)) {
  const messages = initialMessages(config, prompt, image);
  const cwd = provider.needsWorkdir ? await mkdtemp(path.join(os.tmpdir(), 'niro-model-')) : null;
  try {
    if (provider.prepare) await provider.prepare(cwd);
    for (let i = 0; i < turnLimit; i++) {
      const answer = await provider.complete(config, messages, cwd);
      const step = decode(answer);
      if (finalStatuses.has(step?.status)) return step;
      if (typeof step?.tool !== 'string') throw new Error('The agent did not return a file operation or final status.');
      let result;
      try { result = await workspace.tool(step.tool, step.args || {}); }
      catch (error) { result = { error: error.message }; }
      messages.push({ role: 'assistant', content: answer }, { role: 'user', content: 'File tool result:\n' + JSON.stringify(result) });
      if (contextLength(messages, prompt) > contextLimit) throw new Error('The agent reached its file context limit.');
    }
    throw new Error('The agent reached its file operation limit.');
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true });
  }
}
