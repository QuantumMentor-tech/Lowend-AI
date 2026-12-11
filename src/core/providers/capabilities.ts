// Verified video model capabilities. Bundled data is the source of truth; an
// optional remote update can replace it when the URL is configured, and a cached
// copy is used when the network is unavailable.
import { readFileSync } from 'node:fs';
import type { FetchLike } from './types';
import type {
  VideoCapabilityRegistry,
  VideoModelCapability,
} from '../../shared/providers';

export type { VideoCapabilityRegistry, VideoModelCapability, VideoModelLimits } from '../../shared/providers';

const EMPTY: VideoCapabilityRegistry = { version: 0, updatedAt: '', models: [] };

export function parseCapabilities(raw: unknown): VideoCapabilityRegistry {
  const payload = raw as Partial<VideoCapabilityRegistry>;
  const models = Array.isArray(payload?.models)
    ? payload.models
        .map((entry): VideoModelCapability | null => {
          if (!entry || typeof entry.id !== 'string' || typeof entry.provider !== 'string') return null;
          const status =
            entry.status === 'verified' || entry.status === 'deprecated' ? entry.status : 'unverified';
          return {
            id: entry.id,
            provider: entry.provider,
            label: typeof entry.label === 'string' ? entry.label : entry.id,
            verifiedOn: typeof entry.verifiedOn === 'string' ? entry.verifiedOn : null,
            sources: Array.isArray(entry.sources) ? entry.sources.filter((s): s is string => typeof s === 'string') : [],
            status,
            limits: entry.limits && typeof entry.limits === 'object' ? entry.limits : {},
            notes: typeof entry.notes === 'string' ? entry.notes : undefined,
          } satisfies VideoModelCapability;
        })
        .filter((entry): entry is VideoModelCapability => entry !== null)
    : [];
  return {
    version: Number(payload?.version) || 0,
    updatedAt: typeof payload?.updatedAt === 'string' ? payload.updatedAt : '',
    models,
  };
}

export function loadCapabilities(path: string): VideoCapabilityRegistry {
  try {
    return parseCapabilities(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return { ...EMPTY };
  }
}

export function capabilityFor(
  registry: VideoCapabilityRegistry,
  modelId: string,
): VideoModelCapability | null {
  const value = String(modelId ?? '').toLowerCase();
  return registry.models.find((entry) => entry.id.toLowerCase() === value) ?? null;
}

/** Optional remote update; returns null on any failure so the bundled data wins. */
export async function fetchCapabilities(
  url: string,
  fetchImpl: FetchLike,
  signal: AbortSignal,
): Promise<VideoCapabilityRegistry | null> {
  try {
    const res = await fetchImpl(url, { method: 'GET', headers: {}, signal });
    if (!res.ok) return null;
    const text = await res.text();
    return parseCapabilities(JSON.parse(text));
  } catch {
    return null;
  }
}
