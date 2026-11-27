import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export async function prepareExtension(root) {
  const folder = path.join(root, '.niro', 'extension');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await cp(fileURLToPath(new URL('../extension/', import.meta.url)), folder, { recursive: true });
  await cp(fileURLToPath(new URL('../client/', import.meta.url)), path.join(folder, 'client'), { recursive: true });
  return folder;
}
