import { describe, expect, it } from 'vitest';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { issueLicense } from '../../src/core/license/issue';
import { verifyLicense } from '../../src/core/license/verify';

function pair() {
  const { privateKey } = generateKeyPairSync('ed25519');
  const der = createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
  return {
    privateKey,
    privatePem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicRaw: der.subarray(der.length - 32),
  };
}

const keys = pair();
const other = pair();
const now = new Date('2026-06-01T12:00:00Z').getTime();

function issue(overrides: Partial<Parameters<typeof issueLicense>[1]> = {}) {
  return issueLicense(keys.privatePem, {
    email: 'user@example.com',
    tier: 'pro',
    issued: '2026-01-01',
    expires: null,
    ...overrides,
  }).key;
}

describe('offline Ed25519 licences', () => {
  it('accepts a valid pro key', () => {
    const result = verifyLicense(issue(), { now, publicKeyRaw: keys.publicRaw });
    expect(result.ok).toBe(true);
    expect(result.state).toBe('active');
    expect(result.payload?.email).toBe('user@example.com');
  });

  it('rejects a tampered payload', () => {
    const key = issue();
    const bytes = Buffer.from(key, 'base64url');
    bytes[2] ^= 0xff;
    const result = verifyLicense(bytes.toString('base64url'), { now, publicKeyRaw: keys.publicRaw });
    expect(result.ok).toBe(false);
    expect(result.state).toBe('invalid');
  });

  it('rejects a key signed by the wrong private key', () => {
    const foreign = issueLicense(other.privatePem, {
      email: 'user@example.com',
      tier: 'pro',
      issued: '2026-01-01',
      expires: null,
    }).key;
    const result = verifyLicense(foreign, { now, publicKeyRaw: keys.publicRaw });
    expect(result.state).toBe('invalid');
    expect(result.message).toMatch(/invalid|modified/i);
  });

  it('rejects expired licences with a friendly message', () => {
    const result = verifyLicense(issue({ expires: '2026-05-31' }), { now, publicKeyRaw: keys.publicRaw });
    expect(result.state).toBe('expired');
    expect(result.message).toContain('2026-05-31');
  });

  it('rejects truncated keys', () => {
    const key = issue();
    const result = verifyLicense(key.slice(0, 20), { now, publicKeyRaw: keys.publicRaw });
    expect(result.state).toBe('invalid');
    expect(result.message).toMatch(/incomplete|Base64/i);
  });

  it('detects a clock rollback after a previously seen time', () => {
    const result = verifyLicense(issue(), {
      now,
      lastSeen: now + 60 * 60 * 1000,
      publicKeyRaw: keys.publicRaw,
    });
    expect(result.state).toBe('clock-rollback');
    expect(result.message).toMatch(/clock/i);
  });

  it('rejects a machine-bound key on another PC', () => {
    const result = verifyLicense(issue({ machine: 'abc123' }), {
      now,
      machineHash: 'other',
      publicKeyRaw: keys.publicRaw,
    });
    expect(result.state).toBe('moved');
    expect(result.message).toMatch(/another PC|Moving/i);
  });
});

