import fs from 'node:fs';
import path from 'node:path';
import { assertMinimumVersion } from '../security/release-policy';
import { verifyReleaseSignature } from './signing';

export interface SignedCatalogBundle {
  schemaVersion: 1;
  catalogVersion: string;
  issuedAt: string;
  minAppVersion: string;
  models: unknown;
  capabilities: Record<string, unknown>;
  styles: unknown[];
  signature: string;
}

export interface RemoteCatalogLoadResult {
  source: 'remote' | 'cache' | 'bundled';
  catalogVersion: string;
  models: unknown;
  capabilities: Record<string, unknown>;
  styles: unknown[];
  warning?: string;
}

export interface LoadRemoteCatalogOptions {
  bundledModelsPath: string;
  bundledCapabilitiesPath?: string;
  bundledStyles?: unknown[];
  cachePath: string;
  remoteUrl?: string;
  publicKeyPem: string;
  currentAppVersion: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

function readJsonSafe(filePath: string): unknown | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function validateSignedBundle(
  raw: unknown,
  publicKeyPem: string,
  currentAppVersion: string,
): { ok: true; bundle: SignedCatalogBundle } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'Invalid catalog JSON payload.' };
  const bundle = raw as SignedCatalogBundle;
  if (typeof bundle.signature !== 'string' || typeof bundle.catalogVersion !== 'string') {
    return { ok: false, reason: 'Missing catalogVersion or signature.' };
  }
  const sigOk = verifyReleaseSignature(
    bundle as unknown as Record<string, unknown>,
    bundle.signature,
    publicKeyPem,
  );
  if (!sigOk) return { ok: false, reason: 'Remote catalog signature verification failed.' };

  if (bundle.minAppVersion) {
    try {
      assertMinimumVersion(currentAppVersion, bundle.minAppVersion);
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : 'App below catalog minAppVersion.' };
    }
  }
  return { ok: true, bundle };
}

/**
 * Checks the signed remote catalog for models, capabilities, and styles on startup.
 * Falls back cleanly to the last verified cache or the bundled copy on any error.
 */
export async function loadCatalogWithRemoteUpdate(
  opts: LoadRemoteCatalogOptions,
): Promise<RemoteCatalogLoadResult> {
  const bundledModels = readJsonSafe(opts.bundledModelsPath) ?? { version: 2, items: [] };
  const bundledCaps =
    (opts.bundledCapabilitiesPath ? (readJsonSafe(opts.bundledCapabilitiesPath) as Record<string, unknown> | null) : null) ??
    {};
  const bundledStyles = opts.bundledStyles ?? [];

  let warning: string | undefined;

  if (opts.remoteUrl) {
    const fetchImpl = opts.fetchFn ?? globalThis.fetch;
    if (typeof fetchImpl === 'function') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 4000);
      try {
        const res = await fetchImpl(opts.remoteUrl, { signal: controller.signal });
        if (!res.ok) {
          warning = `Remote catalog HTTP ${res.status}; using fallback.`;
        } else {
          const json = await res.json();
          const check = validateSignedBundle(json, opts.publicKeyPem, opts.currentAppVersion);
          if (check.ok) {
            fs.mkdirSync(path.dirname(opts.cachePath), { recursive: true });
            fs.writeFileSync(opts.cachePath, JSON.stringify(check.bundle, null, 2), 'utf8');
            return {
              source: 'remote',
              catalogVersion: check.bundle.catalogVersion,
              models: check.bundle.models,
              capabilities: check.bundle.capabilities ?? bundledCaps,
              styles: check.bundle.styles ?? bundledStyles,
            };
          }
          warning = check.reason;
        }
      } catch (err) {
        warning = `Remote catalog check failed (${err instanceof Error ? err.message : String(err)}); using fallback.`;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const cachedRaw = readJsonSafe(opts.cachePath);
  if (cachedRaw) {
    const check = validateSignedBundle(cachedRaw, opts.publicKeyPem, opts.currentAppVersion);
    if (check.ok) {
      return {
        source: 'cache',
        catalogVersion: check.bundle.catalogVersion,
        models: check.bundle.models,
        capabilities: check.bundle.capabilities ?? bundledCaps,
        styles: check.bundle.styles ?? bundledStyles,
        warning,
      };
    }
  }

  return {
    source: 'bundled',
    catalogVersion: 'bundled',
    models: bundledModels,
    capabilities: bundledCaps,
    styles: bundledStyles,
    warning,
  };
}
