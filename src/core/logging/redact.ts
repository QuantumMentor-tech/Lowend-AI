// Redaction for anything written to logs or shown in diagnostics.
// API keys must never reach a log file, so text passes through here first.
const KEY_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/g, // OpenAI / Anthropic / Stability style
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g, // Anthropic
  /\br8_[A-Za-z0-9]{8,}\b/g, // Replicate
  /\bsk_[A-Za-z0-9]{8,}\b/g, // ElevenLabs
  /\bhf_[A-Za-z0-9]{8,}\b/g, // Hugging Face
  /\bxai-[A-Za-z0-9]{8,}\b/g, // xAI
  /\bgsk_[A-Za-z0-9]{8,}\b/g, // Groq
  /\bAIza[0-9A-Za-z_-]{20,}\b/g, // Google
  /\bAQ\.[0-9A-Za-z._=-]{8,}/g, // Google authorization key
  /\bBearer\s+[A-Za-z0-9._-]{8,}\b/gi,
];

export const REDACTED = '[redacted]';

/** Redact key-like tokens plus any extra literal secrets (e.g. the key just typed). */
export function redactSecrets(text: string, extra: readonly string[] = []): string {
  let out = String(text ?? '');
  for (const secret of extra) {
    if (secret && secret.length >= 4) out = out.split(secret).join(REDACTED);
  }
  for (const re of KEY_PATTERNS) out = out.replace(re, REDACTED);
  return out;
}

/** Mask a key for display: only the last four characters survive. */
export function maskKey(key: string): string {
  const trimmed = String(key ?? '');
  if (trimmed.length < 8) return '••••';
  return `••••${trimmed.slice(-4)}`;
}
