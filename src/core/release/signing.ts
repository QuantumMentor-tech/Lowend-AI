import crypto from 'node:crypto';

/** Deterministic JSON serialization for Ed25519 signing/verification (excludes `signature`). */
export function canonicalReleasePayload(value: Record<string, unknown>): string {
  const clone: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    if (key === 'signature') continue;
    clone[key] = sortValue(value[key]);
  }
  return JSON.stringify(clone);
}

function sortValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortValue);
  if (v && typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) {
      out[k] = sortValue(obj[k]);
    }
    return out;
  }
  return v;
}

export function signReleasePayload(payload: Record<string, unknown>, privateKeyPem: string): string {
  const data = Buffer.from(canonicalReleasePayload(payload), 'utf8');
  return crypto.sign(null, data, privateKeyPem).toString('base64');
}

export function verifyReleaseSignature(
  payload: Record<string, unknown>,
  signatureBase64: string,
  publicKeyPem: string,
): boolean {
  if (!signatureBase64 || !publicKeyPem) return false;
  try {
    const data = Buffer.from(canonicalReleasePayload(payload), 'utf8');
    const sig = Buffer.from(signatureBase64, 'base64');
    return crypto.verify(null, data, publicKeyPem, sig);
  } catch {
    return false;
  }
}
