import { createHash, createPublicKey, verify } from 'node:crypto';
import type { LicensePayload, LicenseStatus, LicenseTier } from '../../shared/license';

/** 32-byte Ed25519 public key. The private key lives only in the offline admin tool. */
export const LICENSE_PUBLIC_KEY_RAW = Buffer.from(
  '2f0fd5e304db91d3f2b45ba83602ae7ac4fe4a97ffe102325032fdc4fdd5da31',
  'hex',
);

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const PAID_TIERS = new Set<LicenseTier>(['pro', 'team']);
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export type LicenseFailure = 'invalid' | 'expired' | 'moved' | 'clock-rollback';

export interface VerifyOptions {
  now?: number;
  machineHash?: string | null;
  lastSeen?: number | null;
  publicKeyRaw?: Buffer;
}

export interface VerifyResult {
  ok: boolean;
  state: LicenseStatus['state'];
  payload?: LicensePayload;
  fingerprint?: string;
  message: string;
}

function publicKey(raw: Buffer) {
  return createPublicKey({
    key: Buffer.concat([SPKI_PREFIX, raw]),
    format: 'der',
    type: 'spki',
  });
}

function parsePayload(bytes: Buffer): LicensePayload | null {
  try {
    const value = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
    if (typeof value.email !== 'string' || !value.email.includes('@')) return null;
    if (value.tier !== 'pro' && value.tier !== 'team') return null;
    if (typeof value.issued !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.issued)) return null;
    if (value.expires !== null && (typeof value.expires !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.expires))) {
      return null;
    }
    if (value.machine !== undefined && typeof value.machine !== 'string') return null;
    return value as unknown as LicensePayload;
  } catch {
    return null;
  }
}

export function decodeLicense(key: string): { payloadBytes: Buffer; signature: Buffer } | null {
  try {
    const decoded = Buffer.from(key.trim(), 'base64url');
    if (decoded.length <= 64) return null;
    return {
      payloadBytes: decoded.subarray(0, decoded.length - 64),
      signature: decoded.subarray(decoded.length - 64),
    };
  } catch {
    return null;
  }
}

export function licenseFingerprint(key: string): string {
  return createHash('sha256').update(key.trim()).digest('hex');
}

/** Verifies signature, tier, expiry, optional machine binding and rollback. */
export function verifyLicense(key: string, options: VerifyOptions = {}): VerifyResult {
  const decoded = decodeLicense(key);
  if (!decoded) {
    return { ok: false, state: 'invalid', message: 'This licence key is incomplete or not valid Base64.' };
  }
  let valid = false;
  try {
    valid = verify(
      null,
      decoded.payloadBytes,
      publicKey(options.publicKeyRaw ?? LICENSE_PUBLIC_KEY_RAW),
      decoded.signature,
    );
  } catch {
    valid = false;
  }
  if (!valid) {
    return {
      ok: false,
      state: 'invalid',
      message: 'This licence key is invalid or was modified. Paste the key exactly as issued.',
    };
  }
  const payload = parsePayload(decoded.payloadBytes);
  if (!payload) {
    return { ok: false, state: 'invalid', message: 'This licence payload is not valid.' };
  }
  const now = options.now ?? Date.now();
  const fingerprint = licenseFingerprint(key);
  if (options.lastSeen && now + CLOCK_SKEW_MS < options.lastSeen) {
    return {
      ok: false,
      state: 'clock-rollback',
      payload,
      fingerprint,
      message: 'The system clock moved backwards. Set the date and time correctly, then try again.',
    };
  }
  if (payload.expires) {
    const expires = new Date(`${payload.expires}T23:59:59.999Z`).getTime();
    if (now > expires) {
      return {
        ok: false,
        state: 'expired',
        payload,
        fingerprint,
        message: `This licence expired on ${payload.expires}. Renew it to keep Pro features.`,
      };
    }
  }
  if (payload.machine && options.machineHash && payload.machine !== options.machineHash) {
    return {
      ok: false,
      state: 'moved',
      payload,
      fingerprint,
      message: 'This licence is bound to another PC. See “Moving to a new PC” for how to transfer it.',
    };
  }
  if (!PAID_TIERS.has(payload.tier)) {
    return { ok: false, state: 'invalid', payload, fingerprint, message: 'This licence tier is not recognised.' };
  }
  return {
    ok: true,
    state: 'active',
    payload,
    fingerprint,
    message: `Licence active for ${payload.email} (${payload.tier}).`,
  };
}

export function statusFromVerify(result: VerifyResult, now = Date.now()): LicenseStatus {
  return {
    state: result.state,
    tier: result.payload?.tier ?? null,
    email: result.payload?.email ?? null,
    issued: result.payload?.issued ?? null,
    expires: result.payload?.expires ?? null,
    machineBound: Boolean(result.payload?.machine),
    fingerprint: result.fingerprint ?? null,
    message: result.message,
    checkedAt: result.ok ? now : null,
  };
}

export function freeStatus(message = 'Free features are always available. Enter a licence to unlock Pro.'): LicenseStatus {
  return {
    state: 'free',
    tier: null,
    email: null,
    issued: null,
    expires: null,
    machineBound: false,
    fingerprint: null,
    message,
    checkedAt: null,
  };
}
