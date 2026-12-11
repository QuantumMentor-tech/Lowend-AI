import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evaluateUpdateManifest,
  executeRollback,
  loadCatalogWithRemoteUpdate,
  markBootHealthy,
  recordBootFailure,
  recordPendingUpdate,
  signReleasePayload,
  type SignedCatalogBundle,
  type SignedUpdateManifest,
} from '../../src/core/release';

function generateEd25519Keys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

describe('release pipeline core', () => {
  it('verifies signed update manifests, enforces minimum-version gate, and rejects tampering', () => {
    const { publicKeyPem, privateKeyPem } = generateEd25519Keys();
    const baseManifest: Omit<SignedUpdateManifest, 'signature'> = {
      version: '0.3.0',
      minAppVersion: '0.2.0',
      url: 'https://updates.lowend.ai/Lowend-0.3.0-setup.exe',
      sha256: 'a'.repeat(64),
      issuedAt: '2026-12-11T12:00:00Z',
    };
    const manifest: SignedUpdateManifest = {
      ...baseManifest,
      signature: signReleasePayload(baseManifest as Record<string, unknown>, privateKeyPem),
    };

    const ok = evaluateUpdateManifest({
      manifest,
      currentVersion: '0.2.0',
      pinnedOrigin: 'https://updates.lowend.ai',
      publicKeyPem,
    });
    expect(ok.status).toBe('update-available');
    expect(ok.updateRequired).toBe(false);

    const blocked = evaluateUpdateManifest({
      manifest,
      currentVersion: '0.1.0',
      pinnedOrigin: 'https://updates.lowend.ai',
      publicKeyPem,
    });
    expect(blocked.status).toBe('minimum-version-blocked');
    expect(blocked.updateRequired).toBe(true);

    const tampered = evaluateUpdateManifest({
      manifest: { ...manifest, url: 'https://evil.example/payload.exe' },
      currentVersion: '0.2.0',
      pinnedOrigin: 'https://updates.lowend.ai',
      publicKeyPem,
    });
    expect(tampered.status).toBe('rejected');
  });

  it('tracks pending update rollback after repeated boot failures', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-rollback-'));
    const statePath = path.join(tmp, 'rollback.json');

    recordPendingUpdate(statePath, '0.2.0', '0.3.0', 'C:/backup/0.2.0.exe');
    const first = recordBootFailure(statePath, '0.3.0');
    expect(first.shouldRollback).toBe(false);

    const second = recordBootFailure(statePath, '0.3.0');
    expect(second.shouldRollback).toBe(true);

    const rolled = executeRollback(statePath, '0.3.0');
    expect(rolled.currentVersion).toBe('0.2.0');
    expect(rolled.rolledBackFrom).toBe('0.3.0');

    const healthy = markBootHealthy(statePath, '0.2.0');
    expect(healthy.pendingVerification).toBe(false);
    expect(healthy.bootFailures).toBe(0);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('loads signed remote catalog for models, capabilities, and styles with fallback to bundled copy', async () => {
    const { publicKeyPem, privateKeyPem } = generateEd25519Keys();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-catalog-'));
    const bundledModelsPath = path.join(tmp, 'bundled_models.json');
    const cachePath = path.join(tmp, 'cache.json');
    fs.writeFileSync(bundledModelsPath, JSON.stringify({ version: 2, items: [{ id: 'bundled-1' }] }), 'utf8');

    const unsignedBundle: Omit<SignedCatalogBundle, 'signature'> = {
      schemaVersion: 1,
      catalogVersion: '2026.12.11',
      issuedAt: '2026-12-11T12:00:00Z',
      minAppVersion: '0.2.0',
      models: { version: 2, items: [{ id: 'remote-1' }] },
      capabilities: { veo3: { maxRefImages: 3 } },
      styles: [{ id: 'cinematic-noir', label: 'Cinematic Noir' }],
    };
    const signedBundle: SignedCatalogBundle = {
      ...unsignedBundle,
      signature: signReleasePayload(unsignedBundle as Record<string, unknown>, privateKeyPem),
    };

    const remoteRes = await loadCatalogWithRemoteUpdate({
      bundledModelsPath,
      cachePath,
      remoteUrl: 'https://updates.lowend.ai/catalog.json',
      publicKeyPem,
      currentAppVersion: '0.2.0',
      fetchFn: (async () => ({ ok: true, json: async () => signedBundle })) as unknown as typeof fetch,
    });
    expect(remoteRes.source).toBe('remote');
    expect(remoteRes.catalogVersion).toBe('2026.12.11');
    expect(remoteRes.capabilities).toEqual({ veo3: { maxRefImages: 3 } });
    expect(remoteRes.styles).toHaveLength(1);

    // Offline fallback uses verified cache
    const cacheRes = await loadCatalogWithRemoteUpdate({
      bundledModelsPath,
      cachePath,
      remoteUrl: 'https://updates.lowend.ai/catalog.json',
      publicKeyPem,
      currentAppVersion: '0.2.0',
      fetchFn: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
    });
    expect(cacheRes.source).toBe('cache');
    expect(cacheRes.catalogVersion).toBe('2026.12.11');

    // Invalid signature with no cache falls back to bundled copy
    fs.rmSync(cachePath);
    const bundledRes = await loadCatalogWithRemoteUpdate({
      bundledModelsPath,
      cachePath,
      remoteUrl: 'https://updates.lowend.ai/catalog.json',
      publicKeyPem,
      currentAppVersion: '0.2.0',
      fetchFn: (async () => ({
        ok: true,
        json: async () => ({ ...signedBundle, catalogVersion: 'tampered' }),
      })) as unknown as typeof fetch,
    });
    expect(bundledRes.source).toBe('bundled');
    expect(bundledRes.models).toEqual({ version: 2, items: [{ id: 'bundled-1' }] });
    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
