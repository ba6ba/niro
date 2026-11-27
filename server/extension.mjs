import { cp, lstat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function prepareExtension(root) {
  const dir = path.join(root, '.niro');
  const folder = path.join(dir, 'extension');
  for (const current of [dir, folder, path.join(folder, 'client')]) {
    await mkdir(current, { recursive: true, mode: 0o700 });
    if (!(await lstat(current)).isDirectory()) throw new Error('Niro requires a local directory at ' + current);
  }
  await cp(fileURLToPath(new URL('../extension/', import.meta.url)), folder, { recursive: true });
  await cp(fileURLToPath(new URL('../client/', import.meta.url)), path.join(folder, 'client'), { recursive: true });
  return folder;
}
