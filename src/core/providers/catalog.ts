// Loads and validates the editable catalog. A bad edit must never crash the app:
// every problem is reported as an issue and the offending entry is dropped.
import type { Catalog, Offering, ProviderConfig, ProviderKind, VoiceInfo } from '../../shared/providers';
import { isBlockedModelId } from './blocked';

export interface CatalogResult {
  catalog: Catalog;
  issues: string[];
}

const KINDS: ProviderKind[] = ['llm', 'image', 'video', 'tts', 'music', 'sfx', 'stock'];
const UNITS = ['llm_tokens', 'image', 'video_second', 'audio_second', 'tts_1k_chars', 'request', 'clip'];

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function parseProvider(id: string, raw: unknown, issues: string[]): ProviderConfig | null {
  if (!isObject(raw)) {
    issues.push(`provider "${id}": not an object`);
    return null;
  }
  const baseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '';
  if (!/^https?:\/\//.test(baseUrl)) {
    issues.push(`provider "${id}": baseUrl must be an http(s) URL`);
    return null;
  }
  const api = typeof raw.api === 'string' ? raw.api.trim() : '';
  if (!api) {
    issues.push(`provider "${id}": missing api adapter id`);
    return null;
  }
  const auth = raw.auth === 'x-goog-api-key' ? 'x-goog-api-key' : 'bearer';
  const voices = Array.isArray(raw.voices)
    ? raw.voices
        .map((voice): VoiceInfo | null => {
          if (!isObject(voice) || typeof voice.id !== 'string' || !voice.id.trim()) return null;
          return {
            id: voice.id.trim(),
            label: typeof voice.label === 'string' && voice.label ? voice.label : voice.id.trim(),
            locale: typeof voice.locale === 'string' ? voice.locale : undefined,
            gender:
              voice.gender === 'female' || voice.gender === 'male' || voice.gender === 'neutral'
                ? voice.gender
                : undefined,
            tags: Array.isArray(voice.tags) ? voice.tags.filter((t): t is string => typeof t === 'string') : undefined,
            bestFor: typeof voice.bestFor === 'string' ? voice.bestFor : undefined,
          };
        })
        .filter((v): v is VoiceInfo => v !== null)
    : undefined;

  return {
    label: typeof raw.label === 'string' && raw.label ? raw.label : id,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    api,
    auth,
    docs: typeof raw.docs === 'string' ? raw.docs : undefined,
    modelsPath: typeof raw.modelsPath === 'string' && raw.modelsPath.trim() ? raw.modelsPath.trim() : undefined,
    timeoutMs: num(raw.timeoutMs),
    enabled: raw.enabled !== false,
    requiresKey: raw.requiresKey !== false,
    voices,
  };
}

function parseOffering(raw: unknown, providers: Record<string, ProviderConfig>, issues: string[]): Offering | null {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) {
    issues.push('offering without an id');
    return null;
  }
  const kind = KINDS.includes(raw.kind as ProviderKind) ? (raw.kind as ProviderKind) : null;
  if (!kind) {
    issues.push(`offering "${id}": unknown kind`);
    return null;
  }
  const provider = typeof raw.provider === 'string' ? raw.provider : '';
  if (!provider || !providers[provider]) {
    issues.push(`offering "${id}": unknown provider "${provider}"`);
    return null;
  }
  const model = typeof raw.model === 'string' ? raw.model.trim() : '';
  if (!model) {
    issues.push(`offering "${id}": missing model id`);
    return null;
  }
  if (isBlockedModelId(model) || isBlockedModelId(id)) {
    issues.push(`offering "${id}": blocked model (Sora / Videos API)`);
    return null;
  }
  const pricing = isObject(raw.pricing) ? raw.pricing : null;
  if (!pricing || !UNITS.includes(pricing.unit as string)) {
    issues.push(`offering "${id}": invalid pricing.unit`);
    return null;
  }
  const inputPer1k = num(pricing.inputPer1k);
  const outputPer1k = num(pricing.outputPer1k);
  const perUnit = num(pricing.perUnit);
  if (pricing.unit === 'llm_tokens' && inputPer1k === undefined && outputPer1k === undefined) {
    issues.push(`offering "${id}": llm pricing needs inputPer1k/outputPer1k`);
    return null;
  }
  if (pricing.unit !== 'llm_tokens' && perUnit === undefined) {
    issues.push(`offering "${id}": pricing needs perUnit`);
    return null;
  }
  const caps = isObject(raw.capabilities) ? raw.capabilities : {};
  return {
    id,
    kind,
    provider,
    api: typeof raw.api === 'string' && raw.api ? raw.api : undefined,
    endpoint: typeof raw.endpoint === 'string' && raw.endpoint ? raw.endpoint : undefined,
    timeoutMs: num(raw.timeoutMs),
    model,
    label: typeof raw.label === 'string' && raw.label ? raw.label : `${provider}/${model}`,
    enabled: raw.enabled !== false,
    pricing: {
      unit: pricing.unit as Offering['pricing']['unit'],
      inputPer1k,
      outputPer1k,
      perUnit,
      minimum: num(pricing.minimum),
      currency: typeof pricing.currency === 'string' ? pricing.currency : undefined,
    },
    capabilities: {
      kind,
      contextTokens: num(caps.contextTokens),
      maxOutputTokens: num(caps.maxOutputTokens),
      json: caps.json === true,
      videoReferenceImages: num(caps.videoReferenceImages),
      videoFrameInterpolation: caps.videoFrameInterpolation === true,
      streaming: caps.streaming === true,
      reference: caps.reference === true,
      maxSeconds: num(caps.maxSeconds),
      maxCharacters: num(caps.maxCharacters),
      formats: Array.isArray(caps.formats) ? caps.formats.filter((f): f is string => typeof f === 'string') : undefined,
    },
    source: typeof raw.source === 'string' ? raw.source : undefined,
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
  };
}

/** Parse a catalog document. Never throws; invalid entries are reported. */
export function parseCatalog(raw: unknown): CatalogResult {
  const issues: string[] = [];
  if (!isObject(raw)) {
    return {
      catalog: { version: 1, currency: 'USD', updatedAt: '', providers: {}, offerings: [] },
      issues: ['catalog is not an object'],
    };
  }

  const providers: Record<string, ProviderConfig> = {};
  const rawProviders = isObject(raw.providers) ? raw.providers : {};
  for (const [id, value] of Object.entries(rawProviders)) {
    const parsed = parseProvider(id, value, issues);
    if (parsed) providers[id] = parsed;
  }

  const offerings: Offering[] = [];
  const seen = new Set<string>();
  const rawOfferings = Array.isArray(raw.offerings) ? raw.offerings : [];
  for (const value of rawOfferings) {
    const offering = parseOffering(value, providers, issues);
    if (!offering) continue;
    if (seen.has(offering.id)) {
      issues.push(`duplicate offering "${offering.id}" ignored`);
      continue;
    }
    seen.add(offering.id);
    offerings.push(offering);
  }

  return {
    catalog: {
      version: num(raw.version) ?? 1,
      currency: typeof raw.currency === 'string' ? raw.currency : 'USD',
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      providers,
      offerings,
    },
    issues,
  };
}

export interface OfferingFilter {
  hasKey(provider: string): boolean;
  providerEnabled(provider: string): boolean;
}

/** Offerings usable right now, in catalog order. */
export function availableOfferings(catalog: Catalog, kind: ProviderKind, filter: OfferingFilter): Offering[] {
  return catalog.offerings.filter((o) => {
    if (o.kind !== kind || !o.enabled) return false;
    const provider = catalog.providers[o.provider];
    if (!provider || !provider.enabled) return false;
    if (!filter.providerEnabled(o.provider)) return false;
    // Free engines (Edge, local Kokoro) need no key.
    if (provider.requiresKey === false) return true;
    return filter.hasKey(o.provider);
  });
}

/** Offerings of a kind regardless of keys, for "why is this disabled" UI. */
export function offeringsOfKind(catalog: Catalog, kind: ProviderKind): Offering[] {
  return catalog.offerings.filter((o) => o.kind === kind);
}

export function getOffering(catalog: Catalog, id: string): Offering | undefined {
  return catalog.offerings.find((o) => o.id === id);
}
