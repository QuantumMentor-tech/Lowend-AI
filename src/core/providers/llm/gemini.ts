// Google Gemini adapter — generateContent REST API.
// Docs (Nov 2026): POST {baseUrl}/models/{model}:generateContent with
// systemInstruction, contents[] and generationConfig; the reply is
// candidates[0].content.parts[].text with usageMetadata token counts.
// https://ai.google.dev/api/generate-content
import type { ProviderAdapter, ProviderRequest } from '../types';
import { ProviderError, httpError } from '../errors';

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
  error?: { message?: string; status?: string; code?: number };
}

/** Join the text parts of the first candidate, ignoring thinking parts. */
export function extractGeminiText(json: unknown): string {
  const payload = json as GeminiResponse;
  const parts = payload?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => p && p.thought !== true && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim();
}

export const geminiAdapter: ProviderAdapter = {
  api: 'gemini-generate-content',
  kind: 'llm',

  async run(request: ProviderRequest, ctx) {
    if (request.kind !== 'llm') {
      throw new ProviderError({
        code: 'unsupported',
        provider: 'gemini',
        message: 'Gemini adapter only handles LLM requests',
        retryable: false,
      });
    }

    const system = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const turns = request.messages.filter((m) => m.role !== 'system');

    const body: Record<string, unknown> = {
      contents: turns.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        maxOutputTokens: request.maxOutputTokens,
        ...(typeof request.temperature === 'number' ? { temperature: request.temperature } : {}),
        ...(request.json ? { responseMimeType: 'application/json' } : {}),
      },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const url = `${ctx.provider.baseUrl}/models/${encodeURIComponent(ctx.offering.model)}:generateContent`;
    const res = await ctx.fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': ctx.apiKey,
      },
      body: JSON.stringify(body),
      signal: ctx.signal,
    });

    const text = await res.text();
    if (!res.ok) throw httpError('gemini', res.status, text);

    let json: GeminiResponse;
    try {
      json = JSON.parse(text) as GeminiResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: 'gemini',
        status: res.status,
        message: 'Gemini returned a non-JSON body',
        detail: text.slice(0, 200),
      });
    }

    const blockReason = json.promptFeedback?.blockReason;
    if (blockReason) {
      throw new ProviderError({
        code: 'content_policy',
        provider: 'gemini',
        message: `Gemini blocked the prompt (${blockReason})`,
        retryable: false,
      });
    }

    const finish = json.candidates?.[0]?.finishReason;
    if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT') {
      throw new ProviderError({
        code: 'content_policy',
        provider: 'gemini',
        message: `Gemini stopped the answer (${finish})`,
        retryable: false,
      });
    }

    const content = extractGeminiText(json);
    if (!content) {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'gemini',
        message: 'Gemini returned no text output',
        detail: finish ? `finishReason: ${finish}` : undefined,
      });
    }

    return {
      text: content,
      usage: {
        inputTokens: json.usageMetadata?.promptTokenCount,
        outputTokens: json.usageMetadata?.candidatesTokenCount,
        raw: json.usageMetadata,
      },
      raw: json,
    };
  },
};

interface InteractionResponse {
  status?: string;
  steps?: { type: string; content?: { type: string; text?: string }[] }[];
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_thought_tokens?: number;
  };
}

/** Gemini 4 uses the Interactions REST API. */
export const geminiInteractionsAdapter: ProviderAdapter = {
  api: 'gemini-interactions',
  kind: 'llm',

  async run(request, ctx) {
    if (request.kind !== 'llm') {
      throw new ProviderError({
        code: 'unsupported',
        provider: 'gemini',
        message: 'Gemini Interactions only handles LLM requests',
        retryable: false,
      });
    }

    const system = request.messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n');
    const turns = request.messages.filter((message) => message.role !== 'system');
    // The app stores plain conversation text, without the signed model steps required for replay.
    const input = turns.length === 1
      ? turns[0].content
      : turns.map((message) => `${message.role}: ${message.content}`).join('\n\n');
    const response = await ctx.fetch(`${ctx.provider.baseUrl}/interactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Revision': '2026-05-20',
        'x-goog-api-key': ctx.apiKey,
      },
      body: JSON.stringify({
        model: ctx.offering.model,
        input,
        store: false,
        system_instruction: system || undefined,
        generation_config: {
          max_output_tokens: request.maxOutputTokens,
          thinking_level: 'low',
        },
        response_format: request.json ? { type: 'text', mime_type: 'application/json' } : undefined,
      }),
      signal: ctx.signal,
    });
    const body = await response.text();
    if (!response.ok) throw httpError('gemini', response.status, body);

    let result: InteractionResponse;
    try {
      result = JSON.parse(body) as InteractionResponse;
    } catch {
      throw new ProviderError({
        code: 'server',
        provider: 'gemini',
        message: 'Gemini Interactions returned a non-JSON body',
      });
    }
    const content = (result?.steps ?? [])
      .filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('')
      .trim();
    if (result?.status === 'incomplete') {
      throw new ProviderError({
        code: 'bad_request',
        provider: 'gemini',
        message: 'Gemini reached its output limit before completing the response.',
      });
    }
    if (!content) {
      throw new ProviderError({
        code: 'server',
        provider: 'gemini',
        message: 'Gemini Interactions returned no text output',
        detail: result?.status,
      });
    }

    const usage = result.usage;
    return {
      text: content,
      usage: {
        inputTokens: usage?.total_input_tokens,
        outputTokens: usage?.total_output_tokens === undefined
          ? undefined
          : usage.total_output_tokens + (usage.total_thought_tokens ?? 0),
        raw: usage,
      },
      raw: result,
    };
  },
};
