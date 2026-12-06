import { createPrivateKey, sign } from 'node:crypto';
import type { LicensePayload, LicenseTier } from '../../shared/license';

export interface IssueInput {
  email: string;
  tier: LicenseTier;
  expires?: string | null;
  machine?: string | null;
  maxTransfers?: number | null;
  issued?: string;
}

export function issueLicense(privateKeyPem: string, input: IssueInput): { key: string; payload: LicensePayload } {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email)) throw new Error('A valid email is required.');
  if (input.tier !== 'pro' && input.tier !== 'team') throw new Error('Tier must be pro or team.');
  if (input.expires && !/^\d{4}-\d{2}-\d{2}$/.test(input.expires)) {
    throw new Error('Expiry must be YYYY-MM-DD.');
  }
  const payload: LicensePayload = {
    email: input.email,
    tier: input.tier,
    issued: input.issued ?? new Date().toISOString().slice(0, 10),
    expires: input.expires ?? null,
  };
  if (input.machine) payload.machine = input.machine;
  if (input.maxTransfers !== undefined && input.maxTransfers !== null) payload.maxTransfers = input.maxTransfers;
  const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = sign(null, payloadBytes, createPrivateKey(privateKeyPem));
  return { key: Buffer.concat([payloadBytes, signature]).toString('base64url'), payload };
}
