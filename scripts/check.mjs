#!/usr/bin/env node
// Syntax-check every source file without a build step. Server code and bin scripts are ES
// modules; browser files are classic scripts unless they use import/export.
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const folders = ['server', 'bin', 'client', 'extension', 'app', 'docs', 'scripts', 'test'];

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(file);
    else if (/\.m?js$/.test(entry.name) || path.basename(dir) === 'bin') yield file;
  }
}

let failed = 0, checked = 0;
for (const folder of folders) {
  for await (const file of walk(path.join(root, folder))) {
    const source = await readFile(file, 'utf8');
    const module = file.endsWith('.mjs') || file.includes(path.sep + 'bin' + path.sep) || /^\s*(?:import|export)\s/m.test(source);
    const result = spawnSync(process.execPath, ['--input-type=' + (module ? 'module' : 'commonjs'), '--check'], { input: source, encoding: 'utf8' });
    checked++;
    if (result.status !== 0) {
      failed++;
      console.error(path.relative(root, file) + '\n' + result.stderr.split('\n').slice(0, 4).join('\n'));
    }
  }
}
console.log(checked + ' files checked, ' + failed + ' with syntax errors.');
process.exitCode = failed ? 1 : 0;
