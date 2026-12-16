import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loopback, parseTarget, projectConfig } from '../server/config.mjs';
import { repo, tempDir } from './helpers/fixtures.mjs';

const keys = ['NIRO_AGENT', 'NIRO_MODEL', 'NIRO_API_URL', 'NIRO_API_KEY'];

function withEnv(t, values) {
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, values);
  t.after(() => {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

test('parseTarget accepts only bare loopback origins', () => {
  assert.equal(loopback('localhost'), true);
  assert.equal(loopback('example.com'), false);
  for (const value of ['http://127.0.0.1:5173', 'https://localhost:3000/', 'http://[::1]:8080']) {
    assert.equal(parseTarget(value).pathname, '/', value);
  }
  for (const value of ['http://example.com:3000', 'http://127.0.0.1:3000/app', 'http://127.0.0.1:3000/?x', 'http://u:p@127.0.0.1:1', 'ftp://127.0.0.1', 'nope']) {
    assert.throws(() => parseTarget(value), /local dev server origin/, value);
  }
});

test('projectConfig defaults the agent from the connection and validates the mode', async t => {
  withEnv(t, {});
  const folder = await tempDir(t);
  assert.equal((await projectConfig({ root: folder, extension: true })).agent, 'none');
  await assert.rejects(projectConfig({ root: folder }), /dev server URL or enable the Chrome extension/);
  await assert.rejects(projectConfig({ root: folder, extension: true, agent: 'gpt' }), /supported agent/);
  await assert.rejects(projectConfig({ root: folder, target: 'http://127.0.0.1:5173', agent: 'mcp' }), /root of a Git checkout/);
  const root = await repo(t, {});
  assert.equal((await projectConfig({ root, target: 'http://127.0.0.1:5173', agent: 'mcp' })).target.port, '5173');
});

test('projectConfig resolves quoted, escaped, tilde and file URL project paths', async t => {
  withEnv(t, {});
  const folder = await tempDir(t);
  const spaced = path.join(folder, 'my app');
  await mkdir(spaced);
  for (const input of ['"' + spaced + '"', "'" + spaced + "'", spaced.replace(/ /g, '\\ '), pathToFileURL(spaced).href]) {
    assert.equal((await projectConfig({ root: input, extension: true })).root, spaced, input);
  }
  assert.equal((await projectConfig({ root: 'my app', extension: true }, { base: folder })).root, spaced);
  assert.equal((await projectConfig({ root: '~', extension: true })).root, await import('node:fs/promises').then(fs => fs.realpath(os.homedir())));
  await writeFile(path.join(folder, 'file.txt'), '');
  await assert.rejects(projectConfig({ root: path.join(folder, 'file.txt'), extension: true }), /points to a file/);
  await assert.rejects(projectConfig({ root: path.join(folder, 'missing'), extension: true }), /not found/);
});

test('adapter mode needs a model, an endpoint, and HTTPS unless the endpoint is local', async t => {
  const root = await repo(t, {});
  const base = { root, target: 'http://127.0.0.1:5173', agent: 'adapter' };
  withEnv(t, {});
  await assert.rejects(projectConfig(base), /Set NIRO_API_URL and NIRO_MODEL/);
  process.env.NIRO_API_URL = 'http://models.example.com/v1/chat/completions';
  await assert.rejects(projectConfig({ ...base, model: 'm' }), /Use HTTPS/);
  process.env.NIRO_API_URL = 'https://user:pw@models.example.com/v1';
  await assert.rejects(projectConfig({ ...base, model: 'm' }), /Use HTTPS/);
  process.env.NIRO_API_URL = 'http://127.0.0.1:11434/v1/chat/completions';
  process.env.NIRO_MODEL = 'env-model';
  const config = await projectConfig(base);
  assert.deepEqual([config.model, config.apiUrl], ['env-model', 'http://127.0.0.1:11434/v1/chat/completions']);
  assert.equal((await projectConfig({ ...base, model: 'explicit' })).model, 'explicit', 'an explicit model wins over the environment');
});

test('CLI agents must be on PATH', async t => {
  withEnv(t, {});
  const root = await repo(t, {});
  const savedPath = process.env.PATH;
  const bin = await tempDir(t);
  const { symlink } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  await symlink(execFileSync('sh', ['-c', 'command -v git']).toString().trim(), path.join(bin, 'git'));
  process.env.PATH = bin;
  t.after(() => { process.env.PATH = savedPath; });
  await assert.rejects(projectConfig({ root, target: 'http://127.0.0.1:5173', agent: 'builtin' }), /Install claude/);
  await assert.rejects(projectConfig({ root, target: 'http://127.0.0.1:5173', agent: 'opencode' }), /Install opencode/);
});
