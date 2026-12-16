import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tempDir } from './helpers/fixtures.mjs';

const binary = new URL('../bin/niro-mcp', import.meta.url).pathname;

function client(t, root) {
  const child = spawn(process.execPath, [binary, '--root', root], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    raw: line => child.stdin.write(line + '\n'),
    async request(id, method, params) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      return JSON.parse((await lines.next()).value);
    },
    async next() { return JSON.parse((await lines.next()).value); }
  };
}

test('niro-mcp negotiates the protocol version and lists its tools', async t => {
  const mcp = client(t, await tempDir(t));
  assert.equal((await mcp.request(1, 'initialize', { protocolVersion: '2025-03-26' })).result.protocolVersion, '2025-03-26');
  assert.equal((await mcp.request(2, 'initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  assert.deepEqual((await mcp.request(3, 'ping')).result, {});
  const { tools } = (await mcp.request(4, 'tools/list')).result;
  assert.deepEqual(tools.map(tool => tool.name), ['niro_next', 'niro_list', 'niro_search', 'niro_read', 'niro_replace', 'niro_finish']);
  assert.deepEqual(tools.find(tool => tool.name === 'niro_replace').inputSchema.required, ['id', 'path', 'before', 'after']);
  assert.deepEqual(tools.find(tool => tool.name === 'niro_next').inputSchema.required, undefined);
  assert.equal((await mcp.request(5, 'resources/list')).error.code, -32601);
});

test('niro-mcp ignores notifications and reports invalid JSON', async t => {
  const mcp = client(t, await tempDir(t));
  mcp.raw(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  mcp.raw('{not json');
  assert.deepEqual((await mcp.next()).error, { code: -32700, message: 'Invalid JSON' });
  assert.equal((await mcp.request(9, 'ping')).id, 9, 'the notification produced no reply');
});

test('tool calls fail clearly without a bridge, with a bad bridge, or with an unknown tool', async t => {
  const root = await tempDir(t);
  const mcp = client(t, root);
  const call = async (id, name) => (await mcp.request(id, 'tools/call', { name, arguments: {} })).result;
  assert.deepEqual(await call(1, 'niro_next'), { isError: true, content: [{ type: 'text', text: 'Start Niro with --agent mcp in this project.' }] });
  assert.match((await call(2, 'shell_exec')).content[0].text, /Unknown Niro tool/);
  assert.match((await call(3, 'niro___proto__')).content[0].text, /Unknown Niro tool/);
  await mkdir(path.join(root, '.niro'));
  for (const origin of ['http://example.com', 'https://127.0.0.1:1', 'http://127.0.0.1:1/path']) {
    await writeFile(path.join(root, '.niro', 'bridge.json'), JSON.stringify({ origin, token: 't' }));
    assert.match((await call(4, 'niro_next')).content[0].text, /bridge configuration is invalid/, origin);
  }
});
