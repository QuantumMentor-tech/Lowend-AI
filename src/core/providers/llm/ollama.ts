import type { ProviderAdapter } from '../types';
import { ProviderError, httpError } from '../errors';

/** Ollama /api/chat; local, no API key. */
export const ollamaAdapter: ProviderAdapter = {
  api: 'ollama-local',
  kind: 'llm',
  async run(request, ctx) {
    if (request.kind !== 'llm') {
      throw new ProviderError({
        code: 'unsupported',
        provider: 'ollama-local',
        message: 'Ollama adapter only handles LLM requests.',
        retryable: false,
      });
    }
    const response = await ctx.fetch(`${ctx.provider.baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ctx.offering.model,
        stream: false,
        ...(request.json ? { format: 'json' } : {}),
        messages: request.messages,
        options: {
          temperature: request.temperature,
          num_predict: request.maxOutputTokens,
        },
      }),
      signal: ctx.signal,
    });
    const text = await response.text();
    if (!response.ok) throw httpError('ollama-local', response.status, text);
    let json: {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
      error?: string;
    };
    try {
      json = JSON.parse(text) as typeof json;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: 'ollama-local',
        message: 'Ollama returned a non-JSON body.',
        detail: text.slice(0, 200),
      });
    }
    if (json.error) {
      throw new ProviderError({ code: 'server', provider: 'ollama-local', message: json.error });
    }
    return {
      text: json.message?.content?.trim() ?? '',
      usage: {
        inputTokens: json.prompt_eval_count,
        outputTokens: json.eval_count,
        unit: 'tokens',
      },
      raw: json,
    };
  },
};
