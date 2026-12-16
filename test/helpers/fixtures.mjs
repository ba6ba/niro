import { mkdtemp, realpath, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from '../../server/snapshots.mjs';

/** A temporary directory removed after the test. */
export async function tempDir(t, prefix = 'niro-unit-') {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** A Git checkout with the given files committed to the index. */
export async function repo(t, files = {}) {
  const root = await tempDir(t, 'niro-repo-');
  git(root, ['init', '-q']);
  for (const [name, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), content);
  }
  if (Object.keys(files).length) git(root, ['add', '--', ...Object.keys(files)]);
  return root;
}

export const pngData = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');
export const jpegData = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');

export function noteInput(overrides = {}) {
  return {
    kind: 'comment', text: 'Make the title larger.', anchor: { x: 10, y: 20 },
    viewport: { width: 1280, height: 800 }, targets: [{ selector: '.title', text: 'Title', tag: 'h1' }],
    ...overrides
  };
}
