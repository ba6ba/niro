// Agent dispatch. Every provider ends a note with { status: 'applied' | 'skipped', summary }
// and only ever changes source through the scoped workspace.
//
// Two provider shapes:
//   complete(config, messages, cwd) → text | { text, usage }   JSON-protocol chat loop below
//   run(config, task, workspace, context) → result             provider owns its loop
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as adapter from './adapter.mjs';
import * as anthropic from './anthropic.mjs';
import * as claudeCode from './claude-code.mjs';
import * as opencode from './opencode.mjs';
import { decode, finalStatuses, operations, protocol } from './protocol.mjs';

export const providers = { adapter, anthropic, builtin: claudeCode, opencode };
export const turnLimit = 18;
export const contextLimit = 100_000;

export function providerFor(agent) {
  if (!Object.hasOwn(providers, agent)) throw new Error('The ' + agent + ' agent does not run inside Niro.');
  return providers[agent];
}

/** Running totals reported back on each note, so users can see what a fix cost. */
export function emptyUsage() {
  return { turns: 0, toolCalls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, costUsd: 0 };
}

export function addUsage(total, part = {}) {
  for (const key of Object.keys(total)) {
    if (typeof part[key] === 'number' && Number.isFinite(part[key])) total[key] += part[key];
  }
  return total;
}

export function initialMessages(config, task) {
  const content = config.agent === 'adapter' && task.image && config.vision
    ? [{ type: 'text', text: task.prompt }, { type: 'image_url', image_url: { url: task.image } }]
    : task.prompt;
  return [{ role: 'system', content: protocol + '\n\n' + task.system }, { role: 'user', content }];
}

function contextLength(messages, prompt) {
  return messages.reduce((total, item) => total + (typeof item.content === 'string' ? item.content.length : prompt.length), 0);
}

async function runOperations(workspace, list, usage) {
  const results = [];
  for (const { tool, args } of list) {
    usage.toolCalls++;
    try { results.push(await workspace.tool(tool, args)); }
    catch (error) { results.push({ error: error.message }); }
  }
  return results;
}

/** The JSON-protocol loop for providers that only exchange text. */
async function chatLoop(config, task, workspace, provider) {
  const usage = emptyUsage();
  const messages = initialMessages(config, task);
  const cwd = provider.needsWorkdir ? await mkdtemp(path.join(os.tmpdir(), 'niro-model-')) : null;
  try {
    if (provider.prepare) await provider.prepare(cwd);
    for (let i = 0; i < turnLimit; i++) {
      const reply = await provider.complete(config, messages, cwd);
      const answer = typeof reply === 'string' || reply == null ? reply : reply.text;
      if (reply && typeof reply === 'object') addUsage(usage, reply.usage);
      usage.turns++;
      const step = decode(answer);
      let feedback;
      if (finalStatuses.has(step?.status)) {
        const edits = step.status === 'applied' && Array.isArray(step.edits) ? step.edits : [];
        const results = await runOperations(workspace, edits.slice(0, 30).map(args => ({ tool: 'replace', args: args || {} })), usage);
        if (!results.some(result => result.error)) return { status: step.status, summary: step.summary, usage };
        feedback = 'Some edits were not applied, so the note is not finished. Fix them and finish again:\n' + JSON.stringify(results);
      } else {
        const list = operations(step);
        if (!list) throw new Error('The agent did not return a file operation or final status.');
        const results = await runOperations(workspace, list, usage);
        feedback = 'File tool result' + (list.length > 1 ? 's' : '') + ':\n' + JSON.stringify(list.length > 1 ? results : results[0]);
      }
      messages.push({ role: 'assistant', content: answer }, { role: 'user', content: feedback });
      if (contextLength(messages, task.prompt) > contextLimit) throw new Error('The agent reached its file context limit.');
    }
    throw new Error('The agent reached its file operation limit.');
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true });
  }
}

/**
 * Run one note to a final status.
 * @param {object} config  Resolved project config (agent, model, apiUrl, apiKey, vision, effort).
 * @param {{system: string, prompt: string, image?: string}} task  Stable instruction and note body.
 * @param {{tool: Function}} workspace  Scoped file workspace from createWorkspace().
 * @param {object} [context]  Extra hooks a provider may need, such as openJob for Claude Code.
 * @param {object} [provider] Override for tests.
 * @returns {Promise<{status: 'applied'|'skipped', summary?: string, usage: object}>}
 */
export async function runAgent(config, task, workspace, context = {}, provider = providerFor(config.agent)) {
  if (provider.run) {
    const result = await provider.run(config, task, workspace, context);
    return { ...result, usage: addUsage(emptyUsage(), result.usage) };
  }
  return chatLoop(config, task, workspace, provider);
}
