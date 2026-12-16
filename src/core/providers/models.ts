// Model-list detection. Providers with a documented GET list endpoint fill the
// dropdowns; providers without one report that clearly and the UI falls back to
// the capability catalog.
import type { FetchLike } from './types';
import type { ModelDetection, Offering, ProviderConfig } from '../../shared/providers';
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
  for (const entry of Array.isArray(payload?.data) ? payload.data : []) {
    if (typeof entry?.id === 'string') ids.push(entry.id);
  }
  for (const entry of Array.isArray(payload?.models) ? payload.models : []) {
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

function detectedChatOfferings(provider: string, json: unknown, allowed: Set<string>): Offering[] {
  if (provider !== 'openrouter' && provider !== 'huggingface') return [];
  const rows = (json as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((entry) => {
    const row = entry as {
      id?: unknown; name?: unknown; context_length?: number;
      architecture?: { input_modalities?: string[]; output_modalities?: string[] };
      pricing?: { prompt?: string | number; completion?: string | number };
      providers?: Array<{ provider?: string; status?: string; context_length?: number; pricing?: { input?: number; output?: number } }>;
    } | null;
    if (!row || typeof row.id !== 'string' || !allowed.has(row.id) || /(?:\/auto|\/audio|\/video)$/.test(row.id)) return [];
    const architecture = row.architecture;
    if (provider === 'openrouter' && (!architecture?.input_modalities?.includes('text') || !architecture?.output_modalities?.includes('text'))) return [];
    if (architecture?.output_modalities && !architecture.output_modalities.includes('text')) return [];
    const host = provider === 'huggingface' && Array.isArray(row.providers)
      ? row.providers.find((entry) => entry.status === 'live' && entry.provider && entry.pricing?.input != null && entry.pricing.output != null)
      : undefined;
    if (!host && (row.pricing?.prompt == null || row.pricing?.completion == null)) return [];
    const inputPer1k = host ? Number(host.pricing?.input) / 1000 : Number(row.pricing?.prompt) * 1000;
    const outputPer1k = host ? Number(host.pricing?.output) / 1000 : Number(row.pricing?.completion) * 1000;
    if (![inputPer1k, outputPer1k].every((price) => Number.isFinite(price) && price >= 0)) return [];
    return [{
      id: `discovered/${provider}/${row.id}`, provider, model: host ? `${row.id}:${host.provider}` : row.id,
      label: typeof row.name === 'string' ? row.name : row.id, kind: 'llm' as const, enabled: true,
      pricing: { unit: 'llm_tokens' as const, inputPer1k, outputPer1k, currency: 'USD' },
      capabilities: { kind: 'llm' as const, contextTokens: host?.context_length ?? row.context_length },
    }];
  });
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
    if (input.providerId === 'gemini') {
      const nextPage = new URL(url);
      const seen = new Set<string>();
      let token = (json as { nextPageToken?: unknown })?.nextPageToken;
      while (typeof token === 'string' && token) {
        if (seen.has(token)) {
          throw new ProviderError({ code: 'server', provider: 'gemini', message: 'Google repeated a model-list page.' });
        }
        seen.add(token);
        nextPage.searchParams.set('pageToken', token);
        const page = await input.fetch(nextPage.href, {
          method: 'GET',
          headers: headersFor(input.provider, input.apiKey),
          signal: input.signal,
        });
        if (!page.ok) throw new ProviderError({
          code: page.status === 429 ? 'rate_limit' : 'server',
          provider: 'gemini',
          message: `Google could not finish listing models (HTTP ${page.status}).`,
        });
        const body: unknown = JSON.parse(await page.text());
        parsed.push(...parseModelList(input.provider.api, body));
        token = (body as { nextPageToken?: unknown })?.nextPageToken;
      }
    }
    const { models, blocked } = filterBlockedModels([...new Set(parsed)]);
    return {
      ok: true,
      provider: input.providerId,
      source: 'endpoint',
      models: models.sort(),
      offerings: detectedChatOfferings(input.providerId, json, new Set(models)),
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
