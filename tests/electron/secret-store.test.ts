import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const okFetch = async () => new Response('{}', { status: 200 });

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
    expect(parsed.providers.openai.hint).toBe('\u2022\u2022\u2022\u2022' + '1234');
  });

  it('reports configured providers with a masked hint and decrypts for the stub test', async () => {
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher(), { fetch: okFetch });
    store.save('anthropic', 'sk-ant-abcdefgh1234');

    const metas = store.list(PROVIDERS);
    const meta = metas.find((m) => m.provider === 'anthropic');
    expect(meta?.configured).toBe(true);
    expect(meta?.hint).toBe('\u2022\u2022\u2022\u2022' + '1234');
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

  it('tests keys only against that provider’s documented endpoint', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher(), { fetch });
    store.save('openrouter', `sk-or-v1-${'a'.repeat(48)}`);
    const result = await store.test('openrouter');
    expect(result.ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/key',
      expect.objectContaining({ headers: { Authorization: expect.stringMatching(/^Bearer sk-or-v1-/) } }),
    );
  });

  it.each([`AQ.${'a'.repeat(48)}`, `AIza${'b'.repeat(35)}`])('passes a Google AI Studio key through to the Gemini API', async (key) => {
    const fetch = vi.fn(okFetch);
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher(), { fetch });
    expect((await store.connect('gemini', key)).ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
      expect.objectContaining({ headers: { 'x-goog-api-key': key } }));
    expect(store.getKey('gemini')).toBe(key);
  });

  it.each([[400, 'invalid-key'], [403, 'permission-denied'], [429, 'rate-limited']])('reports Google HTTP %i and preserves the previously saved key', async (status, code) => {
    const previous = `AIza${'y'.repeat(35)}`;
    const candidate = `AQ.${'z'.repeat(48)}`;
    const fetch = vi.fn(async () => new Response(candidate, { status }));
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher(), { fetch });
    store.save('gemini', previous);
    const result = await store.connect('gemini', candidate);
    expect(result).toMatchObject({ ok: false, code });
    expect(result.message).not.toContain(candidate);
    expect(store.getKey('gemini')).toBe(previous);
  });

  it('accepts Higgsfield 404 as an authenticated missing request id', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 404 }));
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher(), { fetch });
    store.save('higgsfield', 'key-id:key-secret');
    const result = await store.test('higgsfield');
    expect(result.ok).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('api.higgsfield.ai/requests/'),
      expect.objectContaining({ headers: { Authorization: 'Key key-id:key-secret' } }),
    );
  });

  it('rejects malformed keys before any network call', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    const store = new SecretStore(path.join(dir, 'secrets.json'), cipher(), { fetch });
    store.save('higgsfield', 'not-a-pair-at-all');
    const result = await store.test('higgsfield');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('invalid-key');
    expect(fetch).not.toHaveBeenCalled();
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
