import { translateProviderPolicyError } from '../compliance/content-guard';

// Normalised provider failures. Every adapter maps its own transport/HTTP errors
// into one of these codes, so retry and failover logic never depends on a vendor.
export type ProviderErrorCode =
  | 'auth'
  | 'quota'
  | 'rate_limit'
  | 'bad_request'
  | 'timeout'
  | 'network'
  | 'server'
  | 'content_policy'
  | 'unsupported'
  | 'canceled'
  | 'config'
  | 'unknown';

export interface ProviderErrorInit {
  code: ProviderErrorCode;
  message: string;
  provider: string;
  status?: number;
  retryable?: boolean;
  detail?: string;
}

const RETRYABLE: ProviderErrorCode[] = ['rate_limit', 'timeout', 'network', 'server'];

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly provider: string;
  readonly status?: number;
  readonly retryable: boolean;
  readonly detail?: string;

  constructor(init: ProviderErrorInit) {
    super(init.message);
    this.name = 'ProviderError';
    this.code = init.code;
    this.provider = init.provider;
    this.status = init.status;
    this.retryable = init.retryable ?? RETRYABLE.includes(init.code);
    this.detail = init.detail;
  }

  toJSON() {
    return { code: this.code, message: this.message, provider: this.provider, status: this.status };
  }
}

/** HTTP status → normalised code. */
export function codeForStatus(status: number): ProviderErrorCode {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota';
  if (status === 404) return 'unsupported';
  if (status === 408) return 'timeout';
  if (status === 409) return 'server';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  if (status >= 400) return 'bad_request';
  return 'unknown';
}

/** Pull the most useful message out of a provider error body. */
export function messageFromBody(body: string): string {
  const text = String(body ?? '').trim();
  if (!text) return 'empty error body';
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const err = parsed.error;
    if (err && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      const msg = e.message ?? e.status ?? e.code;
      if (typeof msg === 'string' && msg) return msg;
    }
    if (typeof err === 'string' && err) return err;
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    /* not JSON */
  }
  return text.slice(0, 300);
}

export function httpError(provider: string, status: number, body: string): ProviderError {
  const rawMessage = messageFromBody(body);
  if (provider === 'gemini' && status === 429 && /quota exceeded/i.test(rawMessage) &&
      /\blimit:\s*0\s*(?:[,.;]|$)/im.test(rawMessage)) {
    return new ProviderError({
      code: 'quota',
      provider,
      status,
      message: 'This Google API project has zero quota for the selected model. Check its limits in Google AI Studio or choose another model.',
    });
  }
  const policySignal = /safety|policy|moderation|prohibited|violat|blocked|nsfw|copyright|celebrity|real person/i.test(
    rawMessage,
  );
  const code: ProviderErrorCode = policySignal ? 'content_policy' : codeForStatus(status);
  const friendly = code === 'content_policy' ? translateProviderPolicyError(rawMessage, provider) : rawMessage;
  return new ProviderError({
    code,
    provider,
    status,
    message: code === 'content_policy' ? friendly : `${provider} HTTP ${status}: ${rawMessage}`,
    detail: rawMessage,
  });
}

/** Any thrown value → ProviderError. Cancellation is never retried. */
export function normalizeError(err: unknown, provider: string, signal?: AbortSignal): ProviderError {
  if (err instanceof ProviderError) return err;
  if (signal?.aborted) {
    return new ProviderError({ code: 'canceled', provider, message: 'Call cancelled', retryable: false });
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new ProviderError({ code: 'timeout', provider, message: 'Call timed out', retryable: true });
    }
    if (err.name === 'TimeoutError') {
      return new ProviderError({ code: 'timeout', provider, message: 'Call timed out', retryable: true });
    }
    const cause = (err as { cause?: unknown }).cause;
    if (err instanceof TypeError || cause) {
      return new ProviderError({
        code: 'network',
        provider,
        message: `${provider} network error: ${err.message}`,
        retryable: true,
        detail: cause instanceof Error ? cause.message : undefined,
      });
    }
    return new ProviderError({ code: 'unknown', provider, message: err.message });
  }
  return new ProviderError({ code: 'unknown', provider, message: String(err) });
}

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Extra codes to retry beyond the default retryable set. */
  extraRetryable?: ProviderErrorCode[];
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 700,
  maxDelayMs: 8000,
};

export function isRetryable(err: ProviderError, policy: RetryPolicy): boolean {
  if (err.code === 'canceled') return false;
  if (err.code === 'auth' || err.code === 'config' || err.code === 'bad_request') return false;
  if (err.retryable) return true;
  return (policy.extraRetryable ?? []).includes(err.code);
}

/** Exponential backoff with a small deterministic jitter (attempt-stable). */
export function retryDelay(attempt: number, policy: RetryPolicy): number {
  const exp = Math.min(policy.baseDelayMs * 2 ** Math.max(0, attempt - 1), policy.maxDelayMs);
  return Math.round(exp * (1 + Math.min(0.25, attempt * 0.05)));
}

/** Error raised when every offering in the chain failed. */
export class ProviderAggregateError extends Error {
  readonly attempts: {
    offeringId: string;
    provider: string;
    attempt: number;
    code: ProviderErrorCode;
    message: string;
  }[];
  readonly last: ProviderError | null;

  constructor(message: string, attempts: ProviderAggregateError['attempts'], last: ProviderError | null) {
    super(message);
    this.name = 'ProviderAggregateError';
    this.attempts = attempts;
    this.last = last;
  }
}
