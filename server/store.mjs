import { chmod, mkdir, readFile, writeFile, rename, rm, lstat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export async function atomic(file, bytes, mode = 0o600) {
  const temporary = path.join(path.dirname(file), '.niro-' + randomUUID());
  try {
    await writeFile(temporary, bytes, { flag: 'wx', mode });
    await chmod(temporary, mode);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function createStore(root) {
  const dir = path.join(root, '.niro');
  const shots = path.join(dir, 'shots');
  for (const folder of [dir, shots]) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (!(await lstat(folder)).isDirectory()) throw new Error('Niro requires a local directory at ' + folder);
  }
  const file = path.join(dir, 'annotations.json');
  let state;
  try {
    state = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = { notes: [], batches: [] };
  }
  state.noteSequences ??= {};
  for (const note of state.notes) {
    const last = state.noteSequences[note.page] ?? 0;
    note.number ??= last + 1;
    state.noteSequences[note.page] = Math.max(last, note.number);
  }
  let tail = Promise.resolve();
  return {
    dir,
    read: () => state,
    update(mutator) {
      const result = tail.then(async () => {
        const next = structuredClone(state);
        const value = await mutator(next);
        await atomic(file, JSON.stringify(next, null, 2));
        state = next;
        return value;
      });
      tail = result.catch(() => {});
      return result;
    },
    async saveShot(id, data) {
      const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(data || '');
      if (!match || match[2].length > 5_500_000) throw new Error('Choose a PNG or JPEG screenshot under 4 MB.');
      const bytes = Buffer.from(match[2], 'base64');
      const png = match[1] === 'png';
      if (png ? bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' : bytes.subarray(0, 3).toString('hex') !== 'ffd8ff') {
        throw new Error('The screenshot format is invalid.');
      }
      const name = id + (png ? '.png' : '.jpg');
      await atomic(path.join(shots, name), bytes);
      return name;
    },
    shot(name) {
      if (!/^[a-f0-9-]{36}\.(png|jpg)$/.test(name)) throw new Error('Unknown screenshot.');
      return readFile(path.join(shots, name));
    }
  };
}
