import { createHash } from 'node:crypto';
import os from 'node:os';
import type { LicenseStatus } from '../../shared/license';
import { freeStatus, statusFromVerify, verifyLicense } from './verify';

interface SecretLike {
  getKey(provider: string): string | null;
  save(provider: string, value: string): { ok: boolean };
  remove(provider: string): void;
}

interface OnlineCheck {
  revoked?: boolean;
  valid?: boolean;
  message?: string;
}

export interface LicenseServiceOptions {
  secrets: SecretLike;
  now?(): number;
  machineHash?: string;
  checkUrl?: string | null;
  fetch?(url: string, init?: RequestInit): Promise<Response>;
}

interface State {
  lastSeen?: number;
  lastOnlineAt?: number;
}

export function machineFingerprint(): string {
  const cpu = os.cpus()[0]?.model ?? '';
  return createHash('sha256')
    .update(`${os.hostname()}|${process.platform}|${process.arch}|${cpu}`)
    .digest('hex');
}

/** Encrypted-at-rest licence storage and offline verification. */
export class LicenseService {
  private readonly now: () => number;
  private readonly machineHash: string;
  private readonly checkUrl: string | null;
  private readonly fetcher: (url: string, init?: RequestInit) => Promise<Response>;

  constructor(private readonly deps: LicenseServiceOptions) {
    this.now = deps.now ?? Date.now;
    this.machineHash = deps.machineHash ?? machineFingerprint();
    this.checkUrl = deps.checkUrl ?? null;
    this.fetcher = deps.fetch ?? ((url, init) => fetch(url, init));
  }

  private readState(): State {
    try {
      return JSON.parse(this.deps.secrets.getKey('license.state') ?? '{}') as State;
    } catch {
      return {};
    }
  }

  private writeState(next: State): void {
    this.deps.secrets.save('license.state', JSON.stringify(next));
  }

  private async online(key: string, fingerprint: string): Promise<LicenseStatus | null> {
    if (!this.checkUrl) return null;
    try {
      const response = await this.fetcher(this.checkUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ license: key, fingerprint }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return null;
      const json = (await response.json()) as OnlineCheck;
      if (json.revoked || json.valid === false) {
        return {
          state: 'invalid',
          tier: null,
          email: null,
          issued: null,
          expires: null,
          machineBound: false,
          fingerprint,
          message: json.message ?? 'This licence has been revoked. Contact support or renew.',
          checkedAt: this.now(),
        };
      }
      const state = this.readState();
      this.writeState({ ...state, lastOnlineAt: this.now() });
      return null;
    } catch {
      // Offline grace: keep the locally verified licence.
      return null;
    }
  }

  async status(): Promise<LicenseStatus> {
    const key = this.deps.secrets.getKey('license');
    if (!key) return freeStatus();
    const state = this.readState();
    const result = verifyLicense(key, {
      now: this.now(),
      machineHash: this.machineHash,
      lastSeen: state.lastSeen,
    });
    if (result.ok) {
      this.writeState({ ...state, lastSeen: this.now() });
      const online = await this.online(key, result.fingerprint ?? '');
      if (online) return online;
    }
    return statusFromVerify(result, this.now());
  }

  async activate(key: string): Promise<LicenseStatus> {
    const state = this.readState();
    const result = verifyLicense(key, {
      now: this.now(),
      machineHash: this.machineHash,
      lastSeen: state.lastSeen,
    });
    if (!result.ok) return statusFromVerify(result, this.now());
    const saved = this.deps.secrets.save('license', key.trim());
    if (!saved.ok) {
      return {
        ...statusFromVerify(result, this.now()),
        state: 'invalid',
        message: 'The OS encrypted store is unavailable, so the licence cannot be saved.',
      };
    }
    this.writeState({ ...state, lastSeen: this.now(), lastOnlineAt: this.now() });
    const online = await this.online(key, result.fingerprint ?? '');
    if (online) {
      this.deps.secrets.remove('license');
      return online;
    }
    return statusFromVerify(result, this.now());
  }

  async deactivate(): Promise<LicenseStatus> {
    this.deps.secrets.remove('license');
    this.deps.secrets.remove('license.state');
    return freeStatus('Licence removed. Free features remain available.');
  }
}
