import { execFileSync } from 'node:child_process';
import { lstat, readFile, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomic } from './store.mjs';

const sourceFile = /\.(?:html?|[cm]?jsx?|[cm]?tsx?|css|scss|sass|less|vue|svelte|astro|mdx?|erb|hbs|njk|twig|liquid|php|py|rb|go|rs|templ|xml|svg|json|ya?ml)$/i;
const forbidden = /^(?:\.|node_modules$|vendor$|dist$|build$|coverage$|secrets?$|credentials?$)/i;
const sensitiveFile = /(?:secret|credential|password|(?:^|[._-])env(?:[._-]|$)|lock\.(?:json|ya?ml)$)/i;
const fileLimit = 180_000;
export const eligible = name => Boolean(typeof name === 'string' && name.length <= 400
  && !/[\\:\x00-\x1f]/.test(name) && sourceFile.test(name) && name.split('/').every(part => part && !forbidden.test(part))
  && !sensitiveFile.test(path.basename(name)));

export function git(root, args, input) {
  return execFileSync('git', ['-C', root, ...args], {
    input, maxBuffer: 16 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe']
  });
}

export function repository(root) {
  try { return git(root, ['rev-parse', '--show-toplevel']).toString().trim() === root; }
  catch { return false; }
}

async function fileAt(root, name) {
  if (!eligible(name)) throw new Error('This path is outside the supported source files.');
  const file = path.join(root, name);
  const parent = await realpath(path.dirname(file));
  if (parent !== path.dirname(file)) throw new Error('Symbolic links are outside the source workspace.');
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > fileLimit) throw new Error('Choose a regular text file under 180 KB.');
    const bytes = await readFile(file);
    if (bytes.includes(0)) throw new Error('Choose a text source file.');
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { file, bytes, mode: stat.mode & 0o777 };
  } catch (error) {
    if (error.code === 'ENOENT') return { file, bytes: null, mode: 0o644 };
    throw error;
  }
}

export function createWorkspace(root) {
  const files = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).toString().split('\0').filter(eligible);
  const known = new Set(files);
  const staged = new Map();
  const originals = new Map();
  async function original(name) {
    if (!originals.has(name)) originals.set(name, await fileAt(root, name));
    return originals.get(name);
  }
  async function read(name) {
    if (!known.has(name) && !staged.has(name)) throw new Error('Choose a listed source file.');
    return staged.get(name) ?? (await original(name)).bytes?.toString('utf8') ?? '';
  }
  function match(pattern) {
    return [...new Set([...known, ...staged.keys()])].filter(name => name.toLowerCase().includes(pattern.toLowerCase()));
  }
  return {
    savepoint: () => new Map(staged),
    discard(savepoint) {
      staged.clear();
      for (const entry of savepoint) staged.set(...entry);
    },
    async tool(tool, args = {}) {
      if (tool === 'list') {
        const files = match(String(args.contains || ''));
        return { files: files.slice(0, 250), total: files.length };
      }
      if (tool === 'search') {
        const query = String(args.query || '').slice(0, 240).toLowerCase();
        if (!query) throw new Error('Provide a search query.');
        const results = [];
        for (const name of match(String(args.pathContains || '')).slice(0, 2500)) {
          let content;
          try { content = await read(name); } catch { continue; }
          for (const [i, line] of content.split('\n').entries()) {
            if (line.toLowerCase().includes(query)) results.push({ path: name, line: i + 1, text: line.slice(0, 280) });
            if (results.length === 30) return { results };
          }
        }
        return { results };
      }
      if (tool === 'read') {
        const lines = (await read(args.path)).split('\n');
        const start = Number.isSafeInteger(args.start) ? Math.max(1, args.start) : 1;
        return { content: lines.slice(start - 1, start + 499).join('\n').slice(0, 30_000), totalLines: lines.length, start };
      }
      if (tool === 'replace') {
        if (typeof args.before !== 'string' || !args.before || typeof args.after !== 'string') throw new Error('Provide before and after text.');
        const current = await read(args.path);
        const index = current.indexOf(args.before);
        if (index < 0 || current.indexOf(args.before, index + 1) >= 0) throw new Error('The before text must match once.');
        const next = current.slice(0, index) + args.after + current.slice(index + args.before.length);
        if (next.includes('\0') || Buffer.byteLength(next) > fileLimit) throw new Error('The resulting file must be UTF-8 text under 180 KB.');
        if (!staged.has(args.path) && staged.size >= 30) throw new Error('A batch can edit at most 30 source files.');
        await original(args.path);
        staged.set(args.path, next);
        return { staged: args.path };
      }
      throw new Error('Unknown file tool.');
    },
    async changes() {
      const changes = [];
      for (const [name, content] of staged) {
        const before = await original(name);
        if (!before.bytes) throw new Error('Source file disappeared: ' + name);
        const after = Buffer.from(content);
        if (!before.bytes.equals(after)) changes.push({ name, before: before.bytes, after, mode: before.mode });
      }
      return changes;
    }
  };
}

function blob(root, bytes) {
  return git(root, ['hash-object', '-w', '--stdin'], bytes).toString().trim();
}

export function snapshot(root, id, changes) {
  const files = changes.map(({ name, before, after, mode }) => ({
    name, mode, before: before && blob(root, before), after: after && blob(root, after)
  }));
  const entries = files.flatMap(({ before, after }, index) => [before, after].filter(Boolean)
    .map((hash, i) => '100644 blob ' + hash + '\t' + index + '-' + i + '\n'));
  const tree = git(root, ['mktree'], entries.join('')).toString().trim();
  git(root, ['update-ref', 'refs/niro/' + id, tree]);
  return files;
}

export async function applySnapshot(root, files, direction) {
  const undo = direction === 'undo';
  const source = undo ? 'after' : 'before';
  const destination = undo ? 'before' : 'after';
  const actions = [];
  for (const item of files) {
    const current = await fileAt(root, item.name);
    const expected = item[source] ? git(root, ['cat-file', 'blob', item[source]]) : null;
    const next = item[destination] ? git(root, ['cat-file', 'blob', item[destination]]) : null;
    const same = (a, b) => a === b || Boolean(a && b && a.equals(b));
    if (undo && same(current.bytes, next)) continue;
    if (!same(current.bytes, expected) || (current.bytes && current.mode !== item.mode)) {
      throw new Error(item.name + ' changed outside Niro. Review it before ' + (undo ? 'undoing.' : 'applying.'));
    }
    actions.push({ ...current, next, nextMode: item.mode });
  }
  const completed = [];
  try {
    for (const action of actions) {
      const current = await readFile(action.file);
      if (!current.equals(action.bytes)) throw new Error(path.relative(root, action.file) + ' changed during the operation.');
      if (action.next) await atomic(action.file, action.next, action.nextMode);
      else await rm(action.file);
      completed.push(action);
    }
  } catch (error) {
    const rolledBack = await Promise.allSettled(completed.map(action => atomic(action.file, action.bytes, action.mode)));
    if (rolledBack.some(result => result.status === 'rejected')) {
      throw Object.assign(new Error('Some files could not be restored after an error. Use Undo to recover the batch.'), { partial: true });
    }
    throw error;
  }
}
