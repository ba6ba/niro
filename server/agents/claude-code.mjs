// Claude Code, run headless as an MCP client of Niro.
//
// Niro opens a job for the note, then starts `claude --print` with:
//   --tools ""              no built-in tools: no shell, no file access of its own
//   --strict-mcp-config     only the MCP server passed here, none from the user's config
//   --mcp-config niro       bin/niro-mcp, which reaches this job through the bridge
//   --allowedTools          the niro_* tools, pre-approved so print mode does not deny them
//   --system-prompt         replaces Claude Code's large default prompt with Niro's instruction
// Claude Code runs its own tool loop with native tool calls and prompt caching, and the
// note ends when it calls niro_finish. It runs in an empty temporary directory.
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run as runProcess } from './process.mjs';
import { mcpToolNames } from './tools.mjs';

export const command = 'claude';
export const timeout = 15 * 60_000;

export function args(config, system, mcpServer) {
  return [
    '--print', '--output-format', 'json', '--no-session-persistence',
    '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { niro: mcpServer } }),
    '--tools', '',
    '--allowedTools', mcpToolNames.filter(name => name !== 'niro_next').map(name => 'mcp__niro__' + name).join(','),
    '--system-prompt', system,
    ...(config.model ? ['--model', config.model] : [])
  ];
}

export function kickoff(task, jobId) {
  return [
    task.prompt,
    'Job id: ' + jobId,
    'Use the niro_search, niro_read, niro_list and niro_replace tools with this job id to make the edit, then call niro_finish. Do not reply with prose; the note only ends through niro_finish.'
  ].join('\n\n');
}

/** Claude Code's JSON result carries cost and token usage for the whole run. */
export function parseUsage(raw) {
  try {
    const result = JSON.parse(raw);
    return {
      turns: result.num_turns ?? 0,
      inputTokens: result.usage?.input_tokens ?? 0,
      outputTokens: result.usage?.output_tokens ?? 0,
      cacheReadTokens: result.usage?.cache_read_input_tokens ?? 0,
      costUsd: result.total_cost_usd ?? 0
    };
  } catch {
    return {};
  }
}

/**
 * @param {object} config
 * @param {{system: string, prompt: string}} task
 * @param {object} workspace
 * @param {{openJob: Function, mcpServer: {command: string, args: string[]}, exec?: Function}} context
 */
export async function run(config, task, workspace, { openJob, mcpServer, exec = runProcess }) {
  if (!openJob || !mcpServer) throw new Error('Claude Code needs the Niro MCP bridge.');
  const job = openJob(task, workspace);
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'niro-model-'));
  try {
    const finished = job.done.then(result => ({ result }));
    const exited = exec(command, args(config, task.system, mcpServer), kickoff(task, job.id), { cwd, timeout })
      .then(output => ({ output }), error => ({ error }));
    const first = await Promise.race([finished, exited]);
    if (first.result) {
      // Claude ends its turn right after niro_finish; wait briefly for its usage report.
      let timer;
      const grace = new Promise(resolve => { timer = setTimeout(() => resolve({}), 30_000); });
      const last = await Promise.race([exited, grace]);
      clearTimeout(timer);
      const { toolCalls, ...result } = first.result;
      return { ...result, usage: { ...(last.output ? parseUsage(last.output) : {}), toolCalls } };
    }
    job.cancel();
    if (first.error) throw first.error;
    throw new Error('Claude Code stopped without finishing the note.');
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
