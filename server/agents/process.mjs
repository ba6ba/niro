import { spawn } from 'node:child_process';

export const outputLimit = 250_000;

/** Run a CLI agent with stdin input and resolve with its stdout. stderr is discarded. */
export function run(command, args, input, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'ignore'], timeout: options.timeout ?? 120_000 });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    let output = '';
    let settled = false;
    const finish = (fn, value) => { if (!settled) { settled = true; fn(value); } };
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
