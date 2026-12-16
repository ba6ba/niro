// Claude Code CLI in print mode with every tool disabled: it only answers protocol turns.
import { run } from './process.mjs';
import { transcriptText } from './protocol.mjs';

export const needsWorkdir = true;
export const command = 'claude';

export function args(config) {
  return [
    '--print', '--output-format', 'json', '--safe-mode', '--tools', '', '--strict-mcp-config',
    '--disallowedTools', '*',
    '--no-session-persistence', ...(config.model ? ['--model', config.model] : [])
  ];
}

export function parse(raw) {
  let response;
  try { response = JSON.parse(raw); } catch { throw new Error('Claude Code returned unreadable output.'); }
  if (response.is_error) throw new Error('Claude Code returned an error. Check its login and model configuration.');
  return response.result;
}

export async function complete(config, messages, cwd, exec = run) {
  return parse(await exec(command, args(config), transcriptText(messages), { cwd }));
}
