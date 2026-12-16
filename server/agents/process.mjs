import { spawn } from 'node:child_process';

export const outputLimit = 250_000;

/**
 * Run a CLI agent with stdin input and resolve with its stdout. stderr is discarded.
 * The timeout is managed here rather than through spawn's own option, which leaves its
 * timer running when the command cannot start.
 */
export function run(command, args, input, { timeout = 120_000, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    let settled = false;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(reject, new Error(command + ' did not answer within ' + Math.round(timeout / 1000) + ' seconds.'));
    }, timeout);
    function finish(settle, value) {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        settle(value);
      }
    }
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > outputLimit) {
        child.kill('SIGKILL');
        finish(reject, new Error('Agent response was too large.'));
      }
    });
    child.on('error', error => finish(reject, new Error(error.code === 'ENOENT' ? command + ' is missing from PATH.' : command + ' could not start.')));
    child.on('close', code => code === 0
      ? finish(resolve, output)
      : finish(reject, new Error(command + ' exited before returning an answer. Check its login and model configuration.')));
  });
}
