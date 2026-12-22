// Claude through the Anthropic Messages API with native tool use and prompt caching.
// The SDK is an optional dependency, loaded only when this provider runs.
import { anthropicTools } from './tools.mjs';

export const defaultModel = 'claude-opus-5-5';
export const turnLimit = 18;
const efforts = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

async function loadClient(config, factory) {
  if (factory) return factory(config);
  let Anthropic;
  try { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); }
  catch { throw new Error('Run npm install in the Niro folder to add the Anthropic SDK.'); }
  // Without an explicit key the SDK uses ANTHROPIC_API_KEY or an `ant auth login` profile.
  return { client: new Anthropic(config.apiKey ? { apiKey: config.apiKey } : {}), Anthropic };
}

function describe(error, Anthropic) {
  if (!Anthropic || !(error instanceof Anthropic.APIError)) return error;
  if (error instanceof Anthropic.AuthenticationError) return new Error('Anthropic rejected the API key. Check it in the Niro settings.');
  if (error instanceof Anthropic.PermissionDeniedError) return new Error('This API key cannot use the selected model.');
  if (error instanceof Anthropic.NotFoundError) return new Error('The model name was not found. Check it in the Niro settings.');
  if (error instanceof Anthropic.RateLimitError) return new Error('Anthropic rate limit reached. Try again shortly.');
  if (error instanceof Anthropic.APIConnectionError) return new Error('Could not reach the Anthropic API.');
  return new Error('The Anthropic API returned HTTP ' + error.status + '.');
}

function userContent(task, config) {
  const image = config.vision && /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(task.image || '');
  return image
    ? [{ type: 'image', source: { type: 'base64', media_type: image[1], data: image[2] } }, { type: 'text', text: task.prompt }]
    : task.prompt;
}

/**
 * @param {object} config  model, apiKey, effort, vision
 * @param {{system: string, prompt: string, image?: string}} task
 * @param {{tool: Function}} workspace
 * @param {{clientFactory?: Function}} [context]  Test hook returning { client, Anthropic }.
 */
export async function run(config, task, workspace, context = {}) {
  const { client, Anthropic } = await loadClient(config, context.clientFactory);
  const usage = { turns: 0, toolCalls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
  const tools = anthropicTools();
  // The system prompt and tool list never change between notes, so they stay cached.
  const system = [{ type: 'text', text: task.system }];
  const messages = [{ role: 'user', content: userContent(task, config) }];
  let nudged = false;
  for (let turn = 0; turn < turnLimit; turn++) {
    let response;
    try {
      response = await client.messages.create({
        model: config.model || defaultModel,
        max_tokens: 16000,
        cache_control: { type: 'ephemeral' },
        output_config: { effort: efforts.has(config.effort) ? config.effort : 'medium' },
        system, tools, messages
      });
    } catch (error) {
      throw describe(error, Anthropic);
    }
    usage.turns++;
    usage.inputTokens += response.usage?.input_tokens ?? 0;
    usage.outputTokens += response.usage?.output_tokens ?? 0;
    usage.cacheReadTokens += response.usage?.cache_read_input_tokens ?? 0;
    if (response.stop_reason === 'refusal') throw new Error('Claude declined this request.');
    if (response.stop_reason === 'max_tokens') throw new Error('Claude ran out of output tokens before finishing.');
    messages.push({ role: 'assistant', content: response.content });
    const calls = response.content.filter(block => block.type === 'tool_use');
    if (!calls.length) {
      if (nudged) throw new Error('Claude stopped without finishing the note.');
      nudged = true;
      messages.push({ role: 'user', content: 'Finish the note with the finish tool.' });
      continue;
    }
    const results = [];
    let finish;
    for (const call of calls) {
      if (call.name === 'finish') {
        finish = call.input;
        results.push({ type: 'tool_result', tool_use_id: call.id, content: 'Recorded.' });
        continue;
      }
      usage.toolCalls++;
      try {
        const result = await workspace.tool(call.name, call.input || {});
        results.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(result) });
      } catch (error) {
        results.push({ type: 'tool_result', tool_use_id: call.id, content: error.message, is_error: true });
      }
    }
    if (finish && ['applied', 'skipped'].includes(finish.status)) {
      return { status: finish.status, summary: String(finish.summary || ''), usage };
    }
    messages.push({ role: 'user', content: results });
  }
  throw new Error('Claude reached the turn limit for this note.');
}
