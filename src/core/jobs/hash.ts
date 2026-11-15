import { createHash } from 'node:crypto';

/** Stable sha256 of a step's content. Used as the per-step result cache key. */
export function contentHash(parts: readonly (string | number | null | undefined)[]): string {
  const h = createHash('sha256');
  for (const part of parts) {
    h.update(String(part ?? ''));
    h.update('\u0000');
  }
  return h.digest('hex');
}

export function stepCacheKey(jobKind: string, stepKey: string, content: string): string {
  return contentHash([jobKind, stepKey, content]);
}
