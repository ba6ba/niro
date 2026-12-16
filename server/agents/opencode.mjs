// OpenCode 2.x, run standalone with a niro agent whose permissions deny every action.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { run } from './process.mjs';
import { protocol, transcriptText } from './protocol.mjs';

export const needsWorkdir = true;
export const command = 'opencode';

export async function prepare(cwd) {
  const permissions = [{ action: '*', resource: '*', effect: 'deny' }];
  await writeFile(path.join(cwd, 'opencode.json'), JSON.stringify({
    permissions,
    agents: { niro: { mode: 'primary', permissions, system: protocol } }
  }), { mode: 0o600 });
}

export function args(config, input) {
  return ['run', '--standalone', '--format', 'json', '--agent', 'niro', ...(config.model ? ['--model', config.model] : []), input];
}

/** OpenCode streams JSON lines; the answer is the concatenated text events. */
export function parse(raw) {
  const events = raw.split('\n').filter(Boolean).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const answer = events.filter(event => event.type === 'text').map(event => event.part?.text || event.text || '').join('');
  if (!answer.trim()) throw new Error('OpenCode returned no text. Check its login and model configuration.');
  return answer;
}

export async function complete(config, messages, cwd, exec = run) {
  return parse(await exec(command, args(config, transcriptText(messages)), '', { cwd }));
}
