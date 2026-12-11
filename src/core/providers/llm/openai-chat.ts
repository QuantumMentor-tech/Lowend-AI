// OpenAI-compatible chat completions. This one adapter serves OpenAI, DeepSeek,
// Moonshot/Kimi, Qwen (DashScope compatible mode), xAI, Zhipu/GLM, OpenRouter
// chat, and user-defined endpoints. Endpoint: POST {base}/chat/completions.
// https://platform.openai.com/docs/api-reference/chat
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

interface ChatResponse {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string; code?: string | number; type?: string };
}

export function extractChatText(json: unknown): string {
  const payload = json as ChatResponse;
  const content = payload?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content.trim() : '';
}

export const openAiChatAdapter: ProviderAdapter = {
  api: 'openai-chat',
  kind: 'llm',

  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'llm') {
      throw new ProviderError({
        code: 'unsupported',
        provider: ctx.offering.provider,
        message: 'This adapter only handles chat requests.',
        retryable: false,
      });
    }

    const body: Record<string, unknown> = {
      model: ctx.offering.model,
      messages: request.messages,
    };
    if (typeof request.temperature === 'number') body.temperature = request.temperature;
    if (request.maxOutputTokens) body.max_tokens = request.maxOutputTokens;
    if (request.json) body.response_format = { type: 'json_object' };

    const res = await ctx.fetch(`${ctx.provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ctx.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: ctx.signal,
    });

    const text = await res.text();
    if (!res.ok) throw httpError(ctx.offering.provider, res.status, text);

    let json: ChatResponse;
    try {
      json = JSON.parse(text) as ChatResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        status: res.status,
        message: `${ctx.offering.provider} returned a non-JSON body.`,
        detail: text.slice(0, 200),
      });
    }
    if (json.error?.message) {
      throw new ProviderError({
        code: 'bad_request',
        provider: ctx.offering.provider,
        message: json.error.message,
      });
    }

    const answer = extractChatText(json);
    if (!answer && !json.choices?.length) {
      throw new ProviderError({
        code: 'server',
        provider: ctx.offering.provider,
        message: `${ctx.offering.provider} returned no choices.`,
        detail: text.slice(0, 200),
      });
    }

    return {
      text: answer,
      usage: {
        inputTokens: json.usage?.prompt_tokens,
        outputTokens: json.usage?.completion_tokens,
        unit: 'tokens',
      },
      raw: json,
    };
  },
};
