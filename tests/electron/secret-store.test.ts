import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SecretStore, type SafeStorageLike } from '../../electron/secret-store';
import { SettingsStore } from '../../electron/settings-store';
import { PROVIDERS } from '../../src/core/settings/providers';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'lowend-secret-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function cipher(available = true): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, ''),
  };
}

describe('SecretStore', () => {
  it('writes ciphertext only and never the plaintext key', () => {
    const file = path.join(dir, 'secrets.json');
    const store = new SecretStore(file, cipher());
    const key = 'sk-super-secret-value-1234';

    expect(store.save('openai', key)).toEqual({ ok: true });

    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain(key);
    const parsed = JSON.parse(raw) as { providers: Record<string, { cipher: string; hint: string }> };
    expect(parsed.providers.openai.cipher).toBeTruthy();
    expect(parsed.providers.openai.hint).toBe('••••1234');
  });

  it('reports configured providers with a masked hint and decrypts for the stub test', async () => {
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher());
    store.save('anthropic', 'sk-ant-abcdefgh1234');

    const metas = store.list(PROVIDERS);
    const meta = metas.find((m) => m.provider === 'anthropic');
    expect(meta?.configured).toBe(true);
    expect(meta?.hint).toBe('••••1234');
    expect(meta?.updatedAt).toBeTypeOf('number');
    expect(metas.filter((m) => m.configured).length).toBe(1);

    const result = await store.test('anthropic');
    expect(result.ok).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(result)).not.toContain('sk-ant-');
  });

  it('refuses short keys', () => {
    const file = path.join(dir, 'secrets.json');
    const store = new SecretStore(file, cipher());
    expect(store.save('openai', 'abc')).toEqual({ ok: false, error: 'invalid-key' });
    expect(existsSync(file)).toBe(false);
  });

  it('refuses to store anything when OS encryption is unavailable', () => {
    const file = path.join(dir, 'secrets.json');
    const store = new SecretStore(file, cipher(false));
    expect(store.save('openai', 'sk-abcdefgh1234')).toEqual({ ok: false, error: 'encryption-unavailable' });
    expect(existsSync(file)).toBe(false);
    expect(store.list(PROVIDERS).every((m) => !m.configured)).toBe(true);
  });

  it('removes a saved key and clears its metadata', async () => {
    const file = path.join(dir, 'secrets.json');
    const store = new SecretStore(file, cipher());
    store.save('openai', 'sk-abcdefgh1234');
    store.remove('openai');
    expect(store.list(PROVIDERS).find((m) => m.provider === 'openai')?.configured).toBe(false);
    const result = await store.test('openai');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('missing-key');
  });

  it('survives a corrupt secrets file', () => {
    const file = path.join(dir, 'secrets.json');
    writeFileSync(file, '{not json', 'utf8');
    const store = new SecretStore(file, cipher());
    expect(() => store.list(PROVIDERS)).not.toThrow();
    expect(store.list(PROVIDERS).every((m) => !m.configured)).toBe(true);
  });
});

describe('SettingsStore', () => {
  it('persists settings and reloads them', () => {
    const file = path.join(dir, 'settings.json');
    const store = new SettingsStore(file, 'C:/videos');
    expect(store.load().theme).toBe('dark');

    store.update({ theme: 'light', outputDir: 'D:/out' });
    const reloaded = new SettingsStore(file, 'C:/videos');
    expect(reloaded.load()).toMatchObject({ theme: 'light', outputDir: 'D:/out', language: 'en' });
  });

  it('falls back to defaults when the file is corrupt', () => {
    const file = path.join(dir, 'settings.json');
    writeFileSync(file, 'garbage', 'utf8');
    const store = new SettingsStore(file, 'C:/videos');
    expect(store.load().theme).toBe('dark');
    expect(store.load().outputDir).toBe('C:/videos');
  });
});
