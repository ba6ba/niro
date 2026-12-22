import test from 'node:test';
import assert from 'node:assert/strict';
import { link, readFile, symlink, writeFile, mkdir, stat, chmod } from 'node:fs/promises';
import path from 'node:path';
import { applySnapshot, createWorkspace, eligible, git, repository, snapshot } from '../server/snapshots.mjs';
import { repo, tempDir } from './helpers/fixtures.mjs';

test('eligible admits source files and refuses hidden, vendored, sensitive and odd paths', () => {
  for (const name of ['src/App.tsx', 'styles/site.scss', 'index.html', 'app/page.mdx', 'config/theme.yaml', 'a/b/c.vue']) {
    assert.equal(eligible(name), true, name);
  }
  const dotEnv = '.' + 'env';
  for (const name of [
    dotEnv, 'src/.hidden.css', 'node_modules/x/index.js', 'dist/app.js', 'build/a.css', 'vendor/lib.js',
    'secrets/theme.css', 'config/credential.json', 'my-password.json', 'app.env.js', 'package-lock.json', 'pnpm-lock.yaml',
    'image.png', 'a\\b.css', 'c:/x.css', 'src//a.css', '/abs.css', 'x\n.css', 'a/' + 'b'.repeat(400) + '.css', 42
  ]) assert.equal(eligible(name), false, String(name));
});

test('repository is true only at the top of a checkout', async t => {
  const root = await repo(t, { 'a.css': '' });
  await mkdir(path.join(root, 'sub'));
  assert.equal(repository(root), true);
  assert.equal(repository(path.join(root, 'sub')), false);
  assert.equal(repository(await tempDir(t)), false);
});

test('workspace tools list, search, read and stage edits without touching disk', async t => {
  const root = await repo(t, { 'src/a.css': '.a { color: red; }\n.b { color: red; }\n', 'src/b.js': 'export const title = "Hi";\n' });
  await writeFile(path.join(root, 'src/untracked.css'), '.u {}\n');
  await writeFile(path.join(root, '.gitignore'), 'ignored.css\n');
  await writeFile(path.join(root, 'ignored.css'), '.i {}\n');
  const workspace = createWorkspace(root);

  assert.deepEqual((await workspace.tool('list', { contains: 'SRC/' })).files.sort(), ['src/a.css', 'src/b.js', 'src/untracked.css']);
  assert.equal((await workspace.tool('list')).files.includes('ignored.css'), false);
  assert.deepEqual((await workspace.tool('search', { query: 'COLOR', pathContains: 'a.css' })).results.map(item => item.line), [1, 2]);
  await assert.rejects(workspace.tool('search', {}), /search query/);
  const read = await workspace.tool('read', { path: 'src/a.css', start: 2 });
  assert.deepEqual([read.start, read.totalLines, read.content.split('\n')[0]], [2, 3, '.b { color: red; }']);
  await assert.rejects(workspace.tool('read', { path: '.gitignore' }), /listed source file/);
  await assert.rejects(workspace.tool('read', { path: '../outside.css' }), /listed source file/);

  await assert.rejects(workspace.tool('replace', { path: 'src/a.css', before: 'color: red;', after: 'color: blue;' }), /match once/);
  await assert.rejects(workspace.tool('replace', { path: 'src/a.css', before: 'missing', after: 'x' }), /match once/);
  await assert.rejects(workspace.tool('replace', { path: 'src/a.css', before: '', after: 'x' }), /before and after/);
  await assert.rejects(workspace.tool('replace', { path: 'src/a.css', before: '.a', after: 'x\0' }), /UTF-8 text/);
  await assert.rejects(workspace.tool('delete', { path: 'src/a.css' }), /Unknown file tool/);

  const savepoint = workspace.savepoint();
  assert.deepEqual(await workspace.tool('replace', { path: 'src/a.css', before: '.a { color: red; }', after: '.a { color: blue; }' }), { staged: 'src/a.css' });
  assert.match((await workspace.tool('read', { path: 'src/a.css' })).content, /blue/, 'reads see staged edits');
  assert.match(await readFile(path.join(root, 'src/a.css'), 'utf8'), /\.a \{ color: red/, 'disk is untouched');
  const changes = await workspace.changes();
  assert.deepEqual(changes.map(change => change.name), ['src/a.css']);
  assert.equal(changes[0].mode, 0o644);

  workspace.discard(savepoint);
  assert.deepEqual(await workspace.changes(), []);
});

test('a staged edit that is reverted by a later edit is not a change', async t => {
  const root = await repo(t, { 'a.css': '.a{}\n' });
  const workspace = createWorkspace(root);
  await workspace.tool('replace', { path: 'a.css', before: '.a{}', after: '.b{}' });
  await workspace.tool('replace', { path: 'a.css', before: '.b{}', after: '.a{}' });
  assert.deepEqual(await workspace.changes(), []);
});

test('a batch can stage at most 30 files', async t => {
  const files = Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['f' + i + '.css', '.x' + i + '{}\n']));
  const workspace = createWorkspace(await repo(t, files));
  for (let i = 0; i < 30; i++) await workspace.tool('replace', { path: 'f' + i + '.css', before: '.x', after: '.y' });
  await assert.rejects(workspace.tool('replace', { path: 'f30.css', before: '.x', after: '.y' }), /at most 30/);
});

test('large files, binaries, invalid UTF-8 and hard links are refused', async t => {
  const outside = await tempDir(t);
  const root = await repo(t, { 'big.css': 'x'.repeat(180_001), 'bin.js': 'a\0b', 'latin.css': Buffer.from([0xe9]), 'ok.css': '.ok{}' });
  await link(path.join(root, 'ok.css'), path.join(outside, 'hard.css'));
  const workspace = createWorkspace(root);
  await assert.rejects(workspace.tool('read', { path: 'big.css' }), /under 180 KB/);
  await assert.rejects(workspace.tool('read', { path: 'bin.js' }), /text source file/);
  await assert.rejects(workspace.tool('read', { path: 'latin.css' }), TypeError);
  await assert.rejects(workspace.tool('read', { path: 'ok.css' }), /regular text file/, 'hard-linked files could write outside the project');
});

test('files reached through a symlinked folder are refused', async t => {
  const outside = await tempDir(t);
  await writeFile(path.join(outside, 'target.css'), '.secret {}\n');
  const root = await repo(t, {});
  await symlink(outside, path.join(root, 'linked'));
  await writeFile(path.join(root, '.gitignore'), '');
  const workspace = createWorkspace(root);
  // Git lists the symlink itself, not its contents; a crafted path must still be refused.
  await assert.rejects(workspace.tool('read', { path: 'linked/target.css' }), /listed source file/);
  await assert.rejects(workspace.tool('replace', { path: 'linked/target.css', before: '.secret', after: '.x' }), /listed source file|Symbolic links/);
});

test('snapshot records blobs under refs/niro and applySnapshot applies and undoes them', async t => {
  const root = await repo(t, { 'a.css': '.a { color: red; }\n' });
  const file = path.join(root, 'a.css');
  await chmod(file, 0o640);
  const workspace = createWorkspace(root);
  await workspace.tool('replace', { path: 'a.css', before: 'red', after: 'blue' });
  const files = snapshot(root, 'batch-1', await workspace.changes());
  assert.match(git(root, ['rev-parse', 'refs/niro/batch-1']).toString(), /^[0-9a-f]{40}/);
  assert.equal(git(root, ['status', '--porcelain', '--', 'a.css']).toString().trim(), 'A  a.css', 'the index is untouched');

  await applySnapshot(root, files, 'apply');
  assert.match(await readFile(file, 'utf8'), /blue/);
  assert.equal((await stat(file)).mode & 0o777, 0o640, 'file mode is preserved');
  await assert.rejects(applySnapshot(root, files, 'apply'), /changed outside Niro/, 'apply refuses when the file no longer matches before');

  await applySnapshot(root, files, 'undo');
  assert.match(await readFile(file, 'utf8'), /red/);
  await applySnapshot(root, files, 'undo');
  assert.match(await readFile(file, 'utf8'), /red/, 'undo of an already restored file is a no-op');
});

test('undo refuses files edited after the batch and changes nothing', async t => {
  const root = await repo(t, { 'a.css': '.a{color:red}\n', 'b.css': '.b{color:red}\n' });
  const workspace = createWorkspace(root);
  await workspace.tool('replace', { path: 'a.css', before: 'red', after: 'blue' });
  await workspace.tool('replace', { path: 'b.css', before: 'red', after: 'blue' });
  const files = snapshot(root, 'batch-2', await workspace.changes());
  await applySnapshot(root, files, 'apply');
  await writeFile(path.join(root, 'b.css'), '.b{color:green}\n');
  await assert.rejects(applySnapshot(root, files, 'undo'), /b\.css changed outside Niro/);
  assert.match(await readFile(path.join(root, 'a.css'), 'utf8'), /blue/, 'no file is restored when any file conflicts');
});
