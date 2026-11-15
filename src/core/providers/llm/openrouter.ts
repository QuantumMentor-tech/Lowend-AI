// OpenRouter adapter — Responses API.
// Docs (Nov 2026): POST {baseUrl}/responses with {model, input[], max_output_tokens};
// response.output[] carries message items with output_text parts and
// usage {input_tokens, output_tokens}.  https://openrouter.ai/docs/api_reference/responses
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

interface OpenRouterResponse {
  output?: { type?: string; content?: { type?: string; text?: string }[] }[];
  output_text?: string;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
  error?: { message?: string; code?: string | number };
}

/** Concatenate every output_text part of a Responses payload. */
export function extractOpenRouterText(json: unknown): string {
  const payload = json as OpenRouterResponse;
  const parts: string[] = [];
  for (const item of payload?.output ?? []) {
    for (const part of item?.content ?? []) {
      if (typeof part?.text === 'string' && (part.type === 'output_text' || part.type === undefined)) {
        parts.push(part.text);
      }
    }
  }
  if (parts.length === 0 && typeof payload?.output_text === 'string') parts.push(payload.output_text);
  return parts.join('\n').trim();
}

export const openRouterAdapter: ProviderAdapter = {
  api: 'openrouter-responses',
  kind: 'llm',

  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'llm') {
      throw new ProviderError({
        code: 'unsupported',
        provider: 'openrouter',
        message: 'OpenRouter adapter only handles LLM requests',
        retryable: false,
      });
    }

    const body: Record<string, unknown> = {
      model: ctx.offering.model,
      input: request.messages.map((m) => ({
        type: 'message',
        role: m.role,
        content: [{ type: 'input_text', text: m.content }],
      })),
    };
    if (request.maxOutputTokens) body.max_output_tokens = request.maxOutputTokens;
    if (typeof request.temperature === 'number') body.temperature = request.temperature;
    if (request.json) body.text = { format: { type: 'json_object' } };

    const res = await ctx.fetch(`${ctx.provider.baseUrl}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: ctx.signal,
    });

    const text = await res.text();
    if (!res.ok) throw httpError('openrouter', res.status, text);

    let json: OpenRouterResponse;
    try {
      json = JSON.parse(text) as OpenRouterResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: 'openrouter',
        status: res.status,
        message: 'OpenRouter returned a non-JSON body',
        detail: text.slice(0, 200),
      });
    }

    if (json.error?.message) {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'openrouter',
        message: json.error.message,
        retryable: false,
      });
    }

    const content = extractOpenRouterText(json);
    if (!content) {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'openrouter',
        message: 'OpenRouter returned no text output',
      });
    }

    return {
      text: content,
      usage: {
        inputTokens: json.usage?.input_tokens,
        outputTokens: json.usage?.output_tokens,
        raw: json.usage,
      },
      raw: json,
    };
  },
};
