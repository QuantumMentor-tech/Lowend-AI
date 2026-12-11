// Anthropic Messages API. Endpoint: POST {base}/messages; required headers are
// x-api-key and anthropic-version. Docs:
// https://docs.anthropic.com/en/api/messages
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

export const ANTHROPIC_VERSION = '2023-06-01';

interface AnthropicResponse {
  content?: { type?: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string; type?: string };
}

export function extractAnthropicText(json: unknown): string {
  const payload = json as AnthropicResponse;
  return (payload?.content ?? [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('')
    .trim();
}

export const anthropicAdapter: ProviderAdapter = {
  api: 'anthropic-messages',
  kind: 'llm',

  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'llm') {
      throw new ProviderError({
        code: 'unsupported',
        provider: ctx.offering.provider,
        message: 'Anthropic adapter only handles chat requests.',
        retryable: false,
      });
    }

    const system = request.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const messages = request.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({ role: message.role, content: message.content }));

    const body: Record<string, unknown> = {
      model: ctx.offering.model,
      max_tokens: request.maxOutputTokens ?? 1024,
      messages,
    };
    if (system) body.system = system;
    if (typeof request.temperature === 'number') body.temperature = request.temperature;

    const res = await ctx.fetch(`${ctx.provider.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ctx.apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal: ctx.signal,
    });

    const text = await res.text();
    if (!res.ok) throw httpError(ctx.offering.provider, res.status, text);

    let json: AnthropicResponse;
    try {
      json = JSON.parse(text) as AnthropicResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        status: res.status,
        message: 'Anthropic returned a non-JSON body.',
        detail: text.slice(0, 200),
      });
    }
    if (json.error?.message) {
      throw new ProviderError({ code: 'bad_request', provider: ctx.offering.provider, message: json.error.message });
    }

    return {
      text: extractAnthropicText(json),
      usage: {
        inputTokens: json.usage?.input_tokens,
        outputTokens: json.usage?.output_tokens,
        unit: 'tokens',
      },
      raw: json,
    };
  },
};
