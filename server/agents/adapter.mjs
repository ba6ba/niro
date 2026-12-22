// Any OpenAI-compatible chat completions endpoint (NIRO_API_URL / NIRO_MODEL / NIRO_API_KEY).
import { loopback } from '../config.mjs';

export const needsWorkdir = false;

export function assertEndpoint(raw) {
  const endpoint = new URL(raw);
  if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback(endpoint.hostname))) {
    throw new Error('Use HTTPS for a hosted model endpoint.');
  }
  return endpoint;
}

export async function complete(config, messages) {
  const endpoint = assertEndpoint(config.apiUrl);
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(120_000),
    headers: {
      'content-type': 'application/json',
      ...(config.apiKey ? { authorization: 'Bearer ' + config.apiKey } : {})
    },
    body: JSON.stringify({ model: config.model, messages })
  });
  if (!response.ok) throw new Error('Model endpoint returned HTTP ' + response.status + '.');
  const data = await response.json();
  return {
    text: data.choices?.[0]?.message?.content,
    usage: {
      inputTokens: data.usage?.prompt_tokens ?? 0,
      outputTokens: data.usage?.completion_tokens ?? 0,
      cacheReadTokens: data.usage?.prompt_tokens_details?.cached_tokens ?? 0
    }
  };
}
