import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { addUsage, contextLimit, emptyUsage, initialMessages, providerFor, runAgent, turnLimit } from '../server/agents/index.mjs';
import { decode, operations, protocol, transcriptText } from '../server/agents/protocol.mjs';
import { run } from '../server/agents/process.mjs';
import { anthropicTools, mcpToolNames, mcpTools } from '../server/agents/tools.mjs';
import * as adapter from '../server/agents/adapter.mjs';
import * as anthropic from '../server/agents/anthropic.mjs';
import * as claudeCode from '../server/agents/claude-code.mjs';
import * as opencode from '../server/agents/opencode.mjs';
import { tempDir } from './helpers/fixtures.mjs';

const task = { system: 'SYSTEM', prompt: 'PROMPT' };

/** A JSON-protocol provider that replays scripted answers and records each transcript. */
function scripted(answers, extra = {}) {
  const seen = [];
  return {
    seen,
    needsWorkdir: false,
    async complete(config, messages, cwd) {
      seen.push({ messages: structuredClone(messages), cwd });
      const next = answers[seen.length - 1];
      if (typeof next === 'function') return next();
      return typeof next === 'string' ? next : JSON.stringify(next);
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
      const result = typeof results[name] === 'function' ? results[name](args) : results[name];
      if (result instanceof Error) throw result;
      return result ?? { ok: true };
    }
  };
}

test('decode and operations accept single, batched and fenced turns', () => {
  assert.deepEqual(decode('{"status":"applied"}'), { status: 'applied' });
  assert.deepEqual(decode('```json\n{"tool":"list"}\n```'), { tool: 'list' });
  assert.throws(() => decode(undefined), /no text/);
  assert.throws(() => decode('Sure! {"tool":"list"}'), /invalid file-tool response/);
  assert.deepEqual(operations({ tool: 'read', args: { path: 'a' } }), [{ tool: 'read', args: { path: 'a' } }]);
  assert.deepEqual(operations({ tools: [{ tool: 'list' }, { tool: 'search', args: { query: 'x' } }] }), [{ tool: 'list', args: {} }, { tool: 'search', args: { query: 'x' } }]);
  assert.throws(() => operations({ tools: [] }), /between 1 and 6/);
  assert.throws(() => operations({ tools: Array(7).fill({ tool: 'list' }) }), /between 1 and 6/);
  assert.equal(operations({ status: 'done' }), null);
  assert.equal(transcriptText([{ role: 'system', content: 'a' }, { role: 'user', content: 'b' }]), 'SYSTEM\na\n\nUSER\nb');
});

test('the chat loop runs batched operations, returns tool errors to the model and totals usage', async () => {
  const provider = scripted([
    () => ({ text: JSON.stringify({ tools: [{ tool: 'search', args: { query: '.cta' } }, { tool: 'read', args: { path: 'a.css' } }] }), usage: { inputTokens: 100, outputTokens: 10 } }),
    { tool: 'replace' },
    { status: 'applied', summary: 'Made it blue' }
  ]);
  const workspace = recordingWorkspace({ search: { results: [{ path: 'a.css', line: 1 }] }, replace: new Error('The before text must match once.') });
  const result = await runAgent({ agent: 'adapter' }, task, workspace, {}, provider);
  assert.deepEqual([result.status, result.summary], ['applied', 'Made it blue']);
  assert.deepEqual(result.usage, { ...emptyUsage(), turns: 3, toolCalls: 3, inputTokens: 100, outputTokens: 10 });
  assert.deepEqual(workspace.calls.map(call => call[0]), ['search', 'read', 'replace']);
  const last = provider.seen.at(-1).messages;
  assert.equal(last[0].content, protocol + '\n\nSYSTEM');
  assert.equal(last[1].content, 'PROMPT');
  assert.match(last[3].content, /^File tool results:\n\[\{"results"/);
  assert.match(last[5].content, /"error":"The before text must match once\."/);
});

test('edits in the final answer are applied first, and a failed edit keeps the note open', async () => {
  let attempts = 0;
  const workspace = recordingWorkspace({ replace: () => (++attempts === 1 ? new Error('The before text must match once.') : { staged: 'a.css' }) });
  const provider = scripted([
    { status: 'applied', summary: 'one shot', edits: [{ path: 'a.css', before: 'red', after: 'blue' }] },
    { status: 'applied', summary: 'fixed', edits: [{ path: 'a.css', before: 'color: red', after: 'color: blue' }] }
  ]);
  const result = await runAgent({}, task, workspace, {}, provider);
  assert.deepEqual([result.status, result.summary, result.usage.turns], ['applied', 'fixed', 2]);
  assert.match(provider.seen[1].messages.at(-1).content, /not applied, so the note is not finished/);
  const skipped = await runAgent({}, task, recordingWorkspace(), {}, scripted([{ status: 'skipped', summary: 'Not enough context', edits: [{ path: 'x' }] }]));
  assert.equal(skipped.status, 'skipped');
});

test('the chat loop fails on malformed answers, missing tools, and turn or context limits', async () => {
  const workspace = recordingWorkspace();
  await assert.rejects(runAgent({}, task, workspace, {}, scripted(['not json'])), /invalid file-tool response/);
  await assert.rejects(runAgent({}, task, workspace, {}, scripted([{ status: 'done' }])), /did not return a file operation/);
  const forever = scripted(Array(turnLimit + 1).fill({ tool: 'list' }));
  await assert.rejects(runAgent({}, task, workspace, {}, forever), /file operation limit/);
  assert.equal(forever.seen.length, turnLimit);
  const big = recordingWorkspace({ read: { content: 'x'.repeat(contextLimit) } });
  await assert.rejects(runAgent({}, task, big, {}, scripted([{ tool: 'read' }])), /file context limit/);
});

test('CLI chat providers get a private work directory that is removed afterwards', async () => {
  let prepared;
  const provider = scripted([{ status: 'skipped', summary: 'Not enough context' }], { needsWorkdir: true, async prepare(cwd) { prepared = cwd; } });
  assert.equal((await runAgent({}, task, recordingWorkspace(), {}, provider)).status, 'skipped');
  assert.equal(provider.seen[0].cwd, prepared);
  await assert.rejects(access(prepared), { code: 'ENOENT' });
  const failing = scripted([() => { throw new Error('boom'); }], { needsWorkdir: true });
  await assert.rejects(runAgent({}, task, recordingWorkspace(), {}, failing), /boom/);
  await assert.rejects(access(failing.seen[0].cwd), { code: 'ENOENT' });
});

test('providers are registered by agent name, and usage totals ignore junk', () => {
  assert.equal(providerFor('builtin'), claudeCode);
  assert.equal(providerFor('anthropic'), anthropic);
  assert.throws(() => providerFor('mcp'), /does not run inside Niro/);
  assert.deepEqual(addUsage(emptyUsage(), { turns: 2, costUsd: 0.5, inputTokens: NaN, bogus: 9 }), { ...emptyUsage(), turns: 2, costUsd: 0.5 });
  const image = 'data:image/png;base64,AAAA';
  assert.equal(typeof initialMessages({ agent: 'adapter' }, { ...task, image })[1].content, 'string');
  assert.equal(initialMessages({ agent: 'adapter', vision: true }, { ...task, image })[1].content[1].image_url.url, image);
});

test('tool definitions are shared by MCP and the Anthropic provider', () => {
  assert.deepEqual(anthropicTools().map(tool => tool.name), ['list', 'search', 'read', 'replace', 'finish']);
  for (const tool of anthropicTools()) assert.equal(tool.input_schema.additionalProperties, false);
  assert.deepEqual(mcpTools().map(tool => tool.name), mcpToolNames);
  assert.equal(mcpTools()[0].inputSchema.required, undefined, 'niro_next needs no job id');
  assert.deepEqual(mcpTools().find(tool => tool.name === 'niro_replace').inputSchema.required, ['id', 'path', 'before', 'after']);
});

/** Fake Anthropic client that replays responses and records requests. */
function fakeAnthropic(responses) {
  const requests = [];
  class APIError extends Error {}
  class AuthenticationError extends APIError {}
  const Anthropic = { APIError, AuthenticationError, PermissionDeniedError: class extends APIError {}, NotFoundError: class extends APIError {}, RateLimitError: class extends APIError {}, APIConnectionError: class extends APIError {} };
  const client = {
    messages: {
      async create(body) {
        requests.push(structuredClone(body));
        const next = responses[requests.length - 1];
        if (next instanceof Error) throw next;
        return next;
      }
    }
  };
  return { requests, Anthropic, clientFactory: () => ({ client, Anthropic }) };
}

const toolUse = (id, name, input) => ({ type: 'tool_use', id, name, input });
const reply = (content, extra = {}) => ({ content, stop_reason: 'tool_use', usage: { input_tokens: 50, output_tokens: 5, cache_read_input_tokens: 40 }, ...extra });

test('the Anthropic provider uses native tools, parallel calls, caching and the finish tool', async () => {
  const fake = fakeAnthropic([
    reply([{ type: 'text', text: 'Looking' }, toolUse('t1', 'read', { path: 'a.css' }), toolUse('t2', 'search', { query: 'cta' })]),
    reply([toolUse('t3', 'replace', { path: 'a.css', before: 'red', after: 'blue' }), toolUse('t4', 'finish', { status: 'applied', summary: 'Blue' })])
  ]);
  const workspace = recordingWorkspace({ read: { content: 'red' }, search: new Error('nope') });
  const result = await anthropic.run({ effort: 'low', vision: true }, { ...task, image: 'data:image/png;base64,QUJD' }, workspace, { clientFactory: fake.clientFactory });
  assert.deepEqual(result, { status: 'applied', summary: 'Blue', usage: { turns: 2, toolCalls: 3, inputTokens: 100, outputTokens: 10, cacheReadTokens: 80 } });
  const [first, second] = fake.requests;
  assert.equal(first.model, 'claude-opus-5-5');
  assert.deepEqual(first.cache_control, { type: 'ephemeral' });
  assert.deepEqual(first.output_config, { effort: 'low' });
  assert.deepEqual(first.system, [{ type: 'text', text: 'SYSTEM' }]);
  assert.equal(first.messages[0].content[0].source.data, 'QUJD');
  const results = second.messages.at(-1).content;
  assert.deepEqual(results.map(item => [item.tool_use_id, Boolean(item.is_error)]), [['t1', false], ['t2', true]], 'parallel results return in one message');
  assert.deepEqual(workspace.calls.map(call => call[0]), ['read', 'search', 'replace']);
});

test('the Anthropic provider nudges once, then fails, and maps API errors to plain messages', async () => {
  const stalled = fakeAnthropic([reply([{ type: 'text', text: 'done?' }], { stop_reason: 'end_turn' }), reply([{ type: 'text', text: 'still' }], { stop_reason: 'end_turn' })]);
  await assert.rejects(anthropic.run({}, task, recordingWorkspace(), { clientFactory: stalled.clientFactory }), /stopped without finishing/);
  assert.equal(stalled.requests[1].messages.at(-1).content, 'Finish the note with the finish tool.');
  const refused = fakeAnthropic([reply([], { stop_reason: 'refusal' })]);
  await assert.rejects(anthropic.run({}, task, recordingWorkspace(), { clientFactory: refused.clientFactory }), /declined/);
  const { Anthropic } = fakeAnthropic([]);
  const client = { messages: { create: async () => { throw new Anthropic.AuthenticationError('401 sk-ant-secret'); } } };
  await assert.rejects(anthropic.run({}, task, recordingWorkspace(), { clientFactory: () => ({ client, Anthropic }) }), error => {
    assert.equal(error.message, 'Anthropic rejected the API key. Check it in the Niro settings.');
    return true;
  });
});

test('Claude Code runs headless with only Niro MCP tools and ends through the job', async () => {
  const calls = [];
  let job;
  const openJob = () => {
    let resolve;
    job = { id: 'job-1', done: new Promise(res => { resolve = res; }), cancel() { this.cancelled = true; } };
    job.finish = resolve;
    return job;
  };
  const exec = async (...call) => {
    calls.push(call);
    job.finish({ status: 'applied', summary: 'Blue' });
    return JSON.stringify({ num_turns: 4, total_cost_usd: 0.012, usage: { input_tokens: 900, output_tokens: 80, cache_read_input_tokens: 700 } });
  };
  const mcpServer = { command: 'node', args: ['niro-mcp', '--root', '/p'] };
  const result = await claudeCode.run({ model: 'sonnet' }, task, {}, { openJob, mcpServer, exec });
  assert.deepEqual(result, { status: 'applied', summary: 'Blue', usage: { turns: 4, inputTokens: 900, outputTokens: 80, cacheReadTokens: 700, costUsd: 0.012, toolCalls: undefined } });
  const [command, args, input, options] = calls[0];
  assert.equal(command, 'claude');
  assert.equal(args[args.indexOf('--tools') + 1], '', 'no built-in tools');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.deepEqual(JSON.parse(args[args.indexOf('--mcp-config') + 1]), { mcpServers: { niro: mcpServer } });
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__niro__niro_list,mcp__niro__niro_search,mcp__niro__niro_read,mcp__niro__niro_replace,mcp__niro__niro_finish');
  assert.equal(args[args.indexOf('--system-prompt') + 1], 'SYSTEM');
  assert.deepEqual(args.slice(-2), ['--model', 'sonnet']);
  assert.match(input, /^PROMPT\n\nJob id: job-1/);
  assert.match(path.basename(options.cwd), /^niro-model-/);
  await assert.rejects(access(options.cwd), { code: 'ENOENT' });
});

test('Claude Code exiting without niro_finish cancels the job', async () => {
  let cancelled = false;
  const openJob = () => ({ id: 'j', done: new Promise(() => {}), cancel: () => { cancelled = true; } });
  await assert.rejects(claudeCode.run({}, task, {}, { openJob, mcpServer: {}, exec: async () => '{}' }), /stopped without finishing/);
  assert.equal(cancelled, true);
  await assert.rejects(claudeCode.run({}, task, {}, { openJob, mcpServer: {}, exec: async () => { throw new Error('claude is missing from PATH.'); } }), /missing from PATH/);
  await assert.rejects(claudeCode.run({}, task, {}, {}), /needs the Niro MCP bridge/);
  assert.deepEqual(claudeCode.parseUsage('not json'), {});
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

test('adapter posts the transcript with the model and optional bearer key, and reports usage', async t => {
  const service = await endpoint(t, () => [200, { choices: [{ message: { content: '{"status":"skipped"}' } }], usage: { prompt_tokens: 12, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 8 } } }]);
  const messages = [{ role: 'user', content: 'hi' }];
  assert.deepEqual(await adapter.complete({ apiUrl: service.url, model: 'm', apiKey: 'k' }, messages), {
    text: '{"status":"skipped"}', usage: { inputTokens: 12, outputTokens: 3, cacheReadTokens: 8 }
  });
  await adapter.complete({ apiUrl: service.url, model: 'm' }, messages);
  assert.deepEqual(service.requests[0].body, { model: 'm', messages });
  assert.equal(service.requests[0].headers.authorization, 'Bearer k');
  assert.equal(service.requests[1].headers.authorization, undefined);
  assert.throws(() => adapter.assertEndpoint('http://models.example.com/v1'), /Use HTTPS/);
});

test('adapter reports HTTP failures without echoing the response body', async t => {
  const service = await endpoint(t, () => [401, { error: 'bad key sk-123' }]);
  await assert.rejects(adapter.complete({ apiUrl: service.url, model: 'm' }, []), error => error.message === 'Model endpoint returned HTTP 401.');
});

test('opencode writes a deny-all agent config and joins streamed text events', async t => {
  const dir = await tempDir(t);
  await opencode.prepare(dir);
  const config = JSON.parse(await readFile(path.join(dir, 'opencode.json'), 'utf8'));
  assert.deepEqual(config.permissions, [{ action: '*', resource: '*', effect: 'deny' }]);
  assert.equal(config.agents.niro.system, protocol);
  assert.deepEqual(opencode.args({ model: 'p/m' }, 'IN'), ['run', '--standalone', '--format', 'json', '--agent', 'niro', '--model', 'p/m', 'IN']);
  assert.equal(opencode.parse('{"type":"step"}\n{"type":"text","part":{"text":"{\\"a\\""}}\nnoise\n{"type":"text","text":":1}"}\n'), '{"a":1}');
  assert.throws(() => opencode.parse('{"type":"step"}'), /returned no text/);
});

test('run resolves stdout, and reports missing commands, failures, oversized output and timeouts', async () => {
  assert.equal(await run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], 'echo'), 'echo');
  await assert.rejects(run('niro-definitely-missing', [], ''), /missing from PATH/);
  await assert.rejects(run(process.execPath, ['-e', 'process.exit(3)'], ''), /exited before returning an answer/);
  await assert.rejects(run(process.execPath, ['-e', 'process.stdout.write("x".repeat(300000))'], ''), /too large/);
  await assert.rejects(run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], '', { timeout: 100 }), /did not answer within/);
});
