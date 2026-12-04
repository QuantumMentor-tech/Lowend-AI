// API keys are encrypted with Electron safeStorage (OS keychain / DPAPI) and
// stored as ciphertext. There is no plaintext fallback: if the OS cannot
// encrypt, saving is refused and the UI says so.
import fs from 'node:fs';
import path from 'node:path';
import type { KeyTestResult, ProviderInfo, SecretMeta } from '../src/shared/types';
import { maskKey } from '../src/core/logging/redact';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface SecretEntry {
  cipher: string;
  hint: string;
  updatedAt: number;
}

interface SecretFile {
  version: 1;
  providers: Record<string, SecretEntry>;
}

export type SaveResult = { ok: true } | { ok: false; error: 'encryption-unavailable' | 'invalid-key' };

export const MIN_KEY_LENGTH = 8;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

interface KeyCheck {
  url: string;
  headers: Record<string, string>;
  /** 2xx is always accepted; these extra statuses mean the key authenticated. */
  acceptStatuses?: number[];
}

const KEY_CHECKS: Record<string, (key: string) => KeyCheck> = {
  openrouter: (key) => ({
    url: 'https://openrouter.ai/api/v1/key',
    headers: { Authorization: `Bearer ${key}` },
  }),
  gemini: (key) => ({
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    headers: { 'x-goog-api-key': key },
  }),
  higgsfield: (key) => ({
    url: 'https://api.higgsfield.ai/requests/00000000-0000-0000-0000-000000000000/status',
    headers: { Authorization: `Key ${key}` },
    acceptStatuses: [404],
  }),
  fal: (key) => ({
    url: 'https://api.fal.ai/v1/models/usage?limit=1',
    headers: { Authorization: `Key ${key}` },
    acceptStatuses: [403],
  }),
  elevenlabs: (key) => ({
    url: 'https://api.elevenlabs.io/v1/user',
    headers: { 'xi-api-key': key },
  }),
  openai: (key) => ({ url: 'https://api.openai.com/v1/models', headers: { Authorization: `Bearer ${key}` } }),
  anthropic: (key) => ({
    url: 'https://api.anthropic.com/v1/models',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
  }),
  replicate: (key) => ({ url: 'https://api.replicate.com/v1/account', headers: { Authorization: `Bearer ${key}` } }),
  pixabay: (key) => ({
    url: `https://pixabay.com/api/?key=${encodeURIComponent(key)}&per_page=3`,
    headers: {},
  }),
  pexels: (key) => ({
    url: 'https://api.pexels.com/v1/curated?per_page=1',
    headers: { Authorization: key },
  }),
};

const KEY_FORMATS: Record<string, RegExp | null> = {
  openrouter: /^sk-or-v1-.{16,}$/,
  gemini: /^AIza[A-Za-z0-9_-]{20,}$/,
  higgsfield: /^[^:]+:.+$/,
  fal: /^\S{8,}$/,
  elevenlabs: /^sk_.{8,}$/,
  openai: /^sk-.{8,}$/,
  anthropic: /^sk-ant-.{8,}$/,
  replicate: /^r8_.{8,}$/,
  pixabay: null,
  pexels: null,
};

export class SecretStore {
  private readonly file: string;
  private readonly cipher: SafeStorageLike;
  private readonly fetcher: Fetcher;
  private readonly timeoutMs: number;

  constructor(
    file: string,
    cipher: SafeStorageLike,
    options: { fetch?: Fetcher; timeoutMs?: number } = {},
  ) {
    this.file = file;
    this.cipher = cipher;
    this.fetcher = options.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  private read(): SecretFile {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<SecretFile>;
      if (parsed && parsed.version === 1 && parsed.providers && typeof parsed.providers === 'object') {
        return { version: 1, providers: parsed.providers };
      }
    } catch {
      /* missing or corrupt: start empty */
    }
    return { version: 1, providers: {} };
  }

  private write(data: SecretFile): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  list(providers: readonly ProviderInfo[]): SecretMeta[] {
    const data = this.read();
    return providers.map((p) => {
      const entry = data.providers[p.id];
      return {
        provider: p.id,
        configured: Boolean(entry),
        hint: entry ? entry.hint : null,
        updatedAt: entry ? entry.updatedAt : null,
      };
    });
  }

  has(provider: string): boolean {
    return Boolean(this.read().providers[provider]);
  }

  save(provider: string, rawKey: string): SaveResult {
    const key = String(rawKey ?? '').trim();
    if (key.length < MIN_KEY_LENGTH) return { ok: false, error: 'invalid-key' };
    if (!this.cipher.isEncryptionAvailable()) return { ok: false, error: 'encryption-unavailable' };

    const data = this.read();
    data.providers[provider] = {
      cipher: this.cipher.encryptString(key).toString('base64'),
      hint: maskKey(key),
      updatedAt: Date.now(),
    };
    this.write(data);
    return { ok: true };
  }

  remove(provider: string): void {
    const data = this.read();
    if (!data.providers[provider]) return;
    delete data.providers[provider];
    this.write(data);
  }

  /**
   * Decrypted key for an outbound call. Internal to the main process: never log
   * it, never send it to the renderer.
   */
  getKey(provider: string): string | null {
    return this.decrypt(provider);
  }

  /** Internal use only. The value is never logged or sent to the renderer. */
  private decrypt(provider: string): string | null {
    const entry = this.read().providers[provider];
    if (!entry) return null;
    try {
      return this.cipher.decryptString(Buffer.from(entry.cipher, 'base64'));
    } catch {
      return null;
    }
  }

  /**
   * Cheap authenticated call against the provider's own documented endpoint.
   * No key is ever returned, logged, or sent anywhere except that provider.
   */
  async test(provider: string): Promise<KeyTestResult> {
    const started = Date.now();
    if (!this.cipher.isEncryptionAvailable()) {
      return {
        ok: false,
        code: 'encryption-unavailable',
        message: 'OS encryption is unavailable, so no key can be stored on this machine.',
        latencyMs: 0,
      };
    }
    const key = this.decrypt(provider);
    if (!key) {
      return {
        ok: false,
        code: 'missing-key',
        message: 'No API key is saved for this provider yet.',
        latencyMs: 0,
      };
    }
    const format = KEY_FORMATS[provider];
    if (format && !format.test(key)) {
      return {
        ok: false,
        code: 'invalid-key',
        message: 'That key does not match the provider’s documented format.',
        latencyMs: Date.now() - started,
      };
    }
    const check = KEY_CHECKS[provider]?.(key);
    if (!check) {
      return {
        ok: false,
        code: 'unreachable',
        message: 'No live connection check is configured for this provider.',
        latencyMs: Date.now() - started,
      };
    }
    try {
      const response = await this.fetcher(check.url, {
        method: 'GET',
        headers: check.headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const latencyMs = Date.now() - started;
      if (response.ok || check.acceptStatuses?.includes(response.status)) {
        return {
          ok: true,
          message: `Connected to ${provider} (HTTP ${response.status}, ${latencyMs} ms).`,
          latencyMs,
        };
      }
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          code: 'invalid-key',
          message: `${provider} rejected the key (HTTP ${response.status}). Check that it is active and has the right permissions.`,
          latencyMs,
        };
      }
      if (response.status === 429) {
        return {
          ok: true,
          message: `${provider} accepted the key, but the account is rate limited right now (HTTP 429).`,
          latencyMs,
        };
      }
      return {
        ok: false,
        code: 'unreachable',
        message: `${provider} returned HTTP ${response.status}.`,
        latencyMs,
      };
    } catch (error) {
      return {
        ok: false,
        code: 'unreachable',
        message: `Could not reach ${provider}: ${error instanceof Error ? error.message : String(error)}`,
        latencyMs: Date.now() - started,
      };
    }
  }
}
