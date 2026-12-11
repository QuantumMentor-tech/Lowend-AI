// Model-list detection. Providers with a documented GET list endpoint fill the
// dropdowns; providers without one report that clearly and the UI falls back to
// the capability catalog.
import type { FetchLike } from './types';
import type { ModelDetection, ProviderConfig } from '../../shared/providers';
import { ProviderError, normalizeError } from './errors';
import { filterBlockedModels } from './blocked';

export type { ModelDetection, ModelDetectionSource } from '../../shared/providers';

/** Parse the three list shapes we support (OpenAI/Anthropic/Gemini). */
export function parseModelList(api: string, json: unknown): string[] {
  const payload = json as {
    data?: { id?: string }[];
    models?: { name?: string; id?: string }[];
  };
  const ids: string[] = [];
  for (const entry of payload?.data ?? []) {
    if (typeof entry?.id === 'string') ids.push(entry.id);
  }
  for (const entry of payload?.models ?? []) {
    if (typeof entry?.name === 'string') ids.push(entry.name.replace(/^models\//, ''));
    else if (typeof entry?.id === 'string') ids.push(entry.id);
  }
  // Anthropic and Gemini answer under different keys; unrecognised JSON is a
  // malformed response rather than an empty model list.
  if (ids.length === 0 && !Array.isArray(payload?.data) && !Array.isArray(payload?.models)) {
    throw new ProviderError({
      code: 'server',
      provider: api,
      message: 'The model list response had an unexpected shape.',
    });
  }
  return [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
}

function headersFor(provider: ProviderConfig, apiKey: string): Record<string, string> {
  if (provider.api === 'anthropic-messages') {
    return { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  }
  if (provider.auth === 'x-goog-api-key') return { 'x-goog-api-key': apiKey };
  return { Authorization: `Bearer ${apiKey}` };
}

export async function detectProviderModels(input: {
  providerId: string;
  provider: ProviderConfig;
  apiKey: string;
  fetch: FetchLike;
  signal: AbortSignal;
  now(): number;
}): Promise<ModelDetection> {
  const fetchedAt = input.now();
  if (!input.provider.modelsPath) {
    return {
      ok: false,
      provider: input.providerId,
      source: 'catalog',
      models: [],
      blocked: [],
      fetchedAt,
      code: 'no-list-endpoint',
      message: `${input.provider.label} has no model-list endpoint. Using the capability catalog instead.`,
    };
  }
  try {
    const url = input.provider.baseUrl.replace(/\/$/, '') + input.provider.modelsPath;
    const res = await input.fetch(url, {
      method: 'GET',
      headers: headersFor(input.provider, input.apiKey),
      signal: input.signal,
    });
    const body = await res.text();
    if (!res.ok) {
      const code =
        res.status === 401 || res.status === 403
          ? 'auth'
          : res.status === 429
            ? 'rate_limit'
            : res.status >= 500
              ? 'server'
              : 'unsupported';
      return {
        ok: false,
        provider: input.providerId,
        source: 'unsupported',
        models: [],
        blocked: [],
        fetchedAt,
        code,
        message:
          code === 'auth'
            ? `${input.provider.label} rejected the key while listing models.`
            : code === 'rate_limit'
              ? `${input.provider.label} is rate limiting model listing. Try again later.`
              : `${input.provider.label} could not list models (HTTP ${res.status}).`,
      };
    }
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      return {
        ok: false,
        provider: input.providerId,
        source: 'unsupported',
        models: [],
        blocked: [],
        fetchedAt,
        code: 'server',
        message: `${input.provider.label} returned a non-JSON model list.`,
      };
    }
    const parsed = parseModelList(input.provider.api, json);
    const { models, blocked } = filterBlockedModels(parsed);
    return {
      ok: true,
      provider: input.providerId,
      source: 'endpoint',
      models: models.sort(),
      blocked,
      fetchedAt,
      message:
        blocked.length > 0
          ? `Found ${models.length} models. ${blocked.length} blocked model${blocked.length === 1 ? '' : 's'} were hidden.`
          : `Found ${models.length} models.`,
    };
  } catch (err) {
    const error = normalizeError(err, input.providerId, input.signal);
    return {
      ok: false,
      provider: input.providerId,
      source: 'unsupported',
      models: [],
      blocked: [],
      fetchedAt,
      code:
        error.code === 'timeout'
          ? 'timeout'
          : error.code === 'rate_limit'
            ? 'rate_limit'
            : error.code === 'auth'
              ? 'auth'
              : error.code === 'network'
                ? 'network'
                : 'server',
      message: error.message,
    };
  }
}
