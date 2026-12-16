import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { contextLimit, initialMessages, providerFor, runAgent, turnLimit } from '../server/agents/index.mjs';
import { decode, protocol, transcriptText } from '../server/agents/protocol.mjs';
import { run } from '../server/agents/process.mjs';
import * as adapter from '../server/agents/adapter.mjs';
import * as builtin from '../server/agents/builtin.mjs';
import * as opencode from '../server/agents/opencode.mjs';

/** A provider that replays scripted answers and records every transcript it saw. */
function scripted(answers, extra = {}) {
  const seen = [];
  return {
    seen,
    needsWorkdir: false,
    async complete(config, messages, cwd) {
      seen.push({ messages: structuredClone(messages), cwd });
      const next = answers[seen.length - 1];
      return typeof next === 'function' ? next() : typeof next === 'string' ? next : JSON.stringify(next);
    },
    ...extra
  };
}

function recordingWorkspace(results = {}) {
  const calls = [];
  return {
    calls,
    async tool(name, args) {
      calls.push([name, args]);
      if (results[name] instanceof Error) throw results[name];
      return results[name] ?? { ok: true };
    }
  };
}

test('decode accepts plain or fenced JSON and rejects everything else', () => {
  assert.deepEqual(decode('{"status":"applied"}'), { status: 'applied' });
  assert.deepEqual(decode('```json\n{"tool":"list"}\n```'), { tool: 'list' });
  assert.throws(() => decode(undefined), /no text/);
  assert.throws(() => decode('Sure! {"tool":"list"}'), /invalid file-tool response/);
  assert.equal(transcriptText([{ role: 'system', content: 'a' }, { role: 'user', content: 'b' }]), 'SYSTEM\na\n\nUSER\nb');
});

test('the loop dispatches tool calls, feeds results back and returns the final status', async () => {
  const provider = scripted([
    { tool: 'search', args: { query: '.cta' } },
    { tool: 'replace' },
    { status: 'applied', summary: 'Made it blue' }
  ]);
  const workspace = recordingWorkspace({ search: { results: [{ path: 'a.css', line: 1 }] }, replace: new Error('The before text must match once.') });
  const result = await runAgent({ agent: 'adapter' }, 'PROMPT', workspace, undefined, provider);
  assert.deepEqual(result, { status: 'applied', summary: 'Made it blue' });
  assert.deepEqual(workspace.calls, [['search', { query: '.cta' }], ['replace', {}]]);
  const last = provider.seen.at(-1).messages;
  assert.equal(last[0].content, protocol);
  assert.equal(last[1].content, 'PROMPT');
  assert.match(last[3].content, /"path":"a.css"/);
  assert.match(last[5].content, /"error":"The before text must match once\."/, 'tool errors go back to the model instead of failing the note');
});

test('the loop fails on malformed answers, missing tools, and turn or context limits', async () => {
  const workspace = recordingWorkspace();
  await assert.rejects(runAgent({}, 'p', workspace, undefined, scripted(['not json'])), /invalid file-tool response/);
  await assert.rejects(runAgent({}, 'p', workspace, undefined, scripted([{ status: 'done' }])), /did not return a file operation/);
  const forever = scripted(Array(turnLimit + 1).fill({ tool: 'list' }));
  await assert.rejects(runAgent({}, 'p', workspace, undefined, forever), /file operation limit/);
  assert.equal(forever.seen.length, turnLimit);
  const big = recordingWorkspace({ read: { content: 'x'.repeat(contextLimit) } });
  await assert.rejects(runAgent({}, 'p', big, undefined, scripted([{ tool: 'read' }])), /file context limit/);
});

test('CLI providers get a private work directory that is prepared and then removed', async () => {
  let prepared;
  const provider = scripted([{ status: 'skipped', summary: 'Not enough context' }], {
    needsWorkdir: true,
    async prepare(cwd) { prepared = cwd; }
  });
  assert.equal((await runAgent({}, 'p', recordingWorkspace(), undefined, provider)).status, 'skipped');
  assert.equal(provider.seen[0].cwd, prepared);
  assert.match(path.basename(prepared), /^niro-model-/);
  await assert.rejects(access(prepared), { code: 'ENOENT' });

  const failing = scripted([() => { throw new Error('boom'); }], { needsWorkdir: true });
  await assert.rejects(runAgent({}, 'p', recordingWorkspace(), undefined, failing), /boom/);
  await assert.rejects(access(failing.seen[0].cwd), { code: 'ENOENT' }, 'the directory is removed after a failure too');
});

test('screenshots are attached only for vision adapters', () => {
  const image = 'data:image/png;base64,AAAA';
  assert.equal(typeof initialMessages({ agent: 'adapter' }, 'p', image)[1].content, 'string');
  assert.equal(typeof initialMessages({ agent: 'builtin', vision: true }, 'p', image)[1].content, 'string');
  assert.deepEqual(initialMessages({ agent: 'adapter', vision: true }, 'p', image)[1].content, [
    { type: 'text', text: 'p' }, { type: 'image_url', image_url: { url: image } }
  ]);
  assert.throws(() => providerFor('mcp'), /does not run through the chat loop/);
  assert.equal(providerFor('builtin'), builtin);
});

async function endpoint(t, handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ headers: req.headers, body: JSON.parse(body) });
    const [status, data] = handler(requests.length - 1);
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions', requests };
}

test('adapter posts the transcript with the model and optional bearer key', async t => {
  const service = await endpoint(t, () => [200, { choices: [{ message: { content: '{"status":"skipped"}' } }] }]);
  const messages = [{ role: 'user', content: 'hi' }];
  assert.equal(await adapter.complete({ apiUrl: service.url, model: 'm', apiKey: 'k' }, messages), '{"status":"skipped"}');
  assert.equal(await adapter.complete({ apiUrl: service.url, model: 'm' }, messages), '{"status":"skipped"}');
  assert.deepEqual(service.requests[0].body, { model: 'm', messages });
  assert.equal(service.requests[0].headers.authorization, 'Bearer k');
  assert.equal(service.requests[1].headers.authorization, undefined);
  assert.throws(() => adapter.assertEndpoint('http://models.example.com/v1'), /Use HTTPS/);
  assert.equal(adapter.assertEndpoint('https://models.example.com/v1').hostname, 'models.example.com');
});

test('adapter reports HTTP failures without echoing the response body', async t => {
  const service = await endpoint(t, () => [401, { error: 'bad key sk-123' }]);
  await assert.rejects(adapter.complete({ apiUrl: service.url, model: 'm' }, []), error => {
    assert.equal(error.message, 'Model endpoint returned HTTP 401.');
    return true;
  });
});

test('builtin runs Claude Code with every tool disabled and reads its JSON result', async () => {
  const args = builtin.args({ model: 'opus' });
  for (const flag of ['--print', '--safe-mode', '--strict-mcp-config', '--no-session-persistence']) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--disallowedTools') + 1], '*');
  assert.deepEqual(args.slice(-2), ['--model', 'opus']);
  assert.equal(builtin.args({}).includes('--model'), false);
  assert.equal(builtin.parse('{"result":"{}"}'), '{}');
  assert.throws(() => builtin.parse('{"is_error":true}'), /returned an error/);
  assert.throws(() => builtin.parse('oops'), /unreadable/);
  const calls = [];
  const answer = await builtin.complete({}, [{ role: 'user', content: 'x' }], '/tmp/w', async (...call) => { calls.push(call); return '{"result":"ok"}'; });
  assert.equal(answer, 'ok');
  assert.deepEqual([calls[0][0], calls[0][2], calls[0][3]], ['claude', 'USER\nx', { cwd: '/tmp/w' }]);
});

test('opencode writes a deny-all agent config and joins streamed text events', async t => {
  const { tempDir } = await import('./helpers/fixtures.mjs');
  const dir = await tempDir(t);
  await opencode.prepare(dir);
  const config = JSON.parse(await readFile(path.join(dir, 'opencode.json'), 'utf8'));
  assert.deepEqual(config.permissions, [{ action: '*', resource: '*', effect: 'deny' }]);
  assert.equal(config.agents.niro.system, protocol);
  assert.deepEqual(opencode.args({ model: 'p/m' }, 'IN'), ['run', '--standalone', '--format', 'json', '--agent', 'niro', '--model', 'p/m', 'IN']);
  assert.equal(opencode.parse('{"type":"step"}\n{"type":"text","part":{"text":"{\\"a\\""}}\nnoise\n{"type":"text","text":":1}"}\n'), '{"a":1}');
  assert.throws(() => opencode.parse('{"type":"step"}'), /returned no text/);
});

test('run resolves stdout, and reports missing commands, failures and oversized output', async () => {
  assert.equal(await run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], 'echo'), 'echo');
  await assert.rejects(run('niro-definitely-missing', [], ''), /missing from PATH/);
  await assert.rejects(run(process.execPath, ['-e', 'process.exit(3)'], ''), /exited before returning an answer/);
  await assert.rejects(run(process.execPath, ['-e', 'process.stdout.write("x".repeat(300000))'], ''), /too large/);
  await assert.rejects(run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], '', { timeout: 100 }), /did not answer within/);
});
