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

export class SecretStore {
  private readonly file: string;
  private readonly cipher: SafeStorageLike;

  constructor(file: string, cipher: SafeStorageLike) {
    this.file = file;
    this.cipher = cipher;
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
   * Connection check. This is a stub: it validates that a key is stored and
   * that encryption works, then simulates a round trip. No network call is made
   * and no key is ever returned.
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
    if (!this.decrypt(provider)) {
      return {
        ok: false,
        code: 'missing-key',
        message: 'No API key is saved for this provider yet.',
        latencyMs: 0,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 220 + Math.floor(Math.random() * 180)));
    return {
      ok: true,
      message: 'Stub check passed: key is stored and decryptable. Live provider calls arrive with the provider layer.',
      latencyMs: Date.now() - started,
    };
  }
}
