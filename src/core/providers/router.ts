// Runs a provider request with retry + failover, and reports every attempt so
// the caller can write the cost ledger. Adapters stay dumb: the router owns
// policy (attempts, backoff, timeout, next provider).
import type { AssetInfo, CallCost, Catalog, ModelRouting, Offering, ProviderKind } from '../../shared/providers';
import { availableOfferings } from './catalog';
import {
  DEFAULT_RETRY_POLICY,
  ProviderAggregateError,
  ProviderError,
  isRetryable,
  normalizeError,
  retryDelay,
  type RetryPolicy,
} from './errors';
import { costFromUsage, currencyOf, estimateCost } from './pricing';
import type { FetchLike, ProviderAdapter, ProviderCallResult, ProviderRequest, Usage } from './types';

export interface AttemptRecord {
  projectId: string | null;
  action: string;
  kind: ProviderKind;
  offeringId: string;
  provider: string;
  model: string;
  estimated: number;
  actual: number;
  currency: string;
  units: number | null;
  unit: string | null;
  status: 'ok' | 'failed';
  errorCode: string | null;
  createdAt: number;
}

export interface RouterOptions {
  catalog: Catalog;
  adapters: Record<string, ProviderAdapter>;
  hasKey(provider: string): boolean;
  providerEnabled(provider: string): boolean;
  /** Enables connected cloud defaults while preserving explicit feature overrides and local fallback. */
  modelRouting?(): ModelRouting;
  /** Return the decrypted key, or null. The router never persists it. */
  apiKeyFor(provider: string): string | null;
  fetch: FetchLike;
  retry?: RetryPolicy;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Fallback timeout when the provider config has none. */
  defaultTimeoutMs?: number;
  onAttempt?(record: AttemptRecord): void;
  logger?(message: string): void;
}

export interface RunOptions {
  onlyOfferingId?: string;
  maxAttempts?: number;
  signal?: AbortSignal;
  projectId?: string;
  action?: string;
  /** Try this provider first (the rest stay as failover). */
  preferProvider?: string;
  /**
   * Try this model first inside the preferred provider, e.g. a per-scene model
   * override. Other offerings stay as failover, so one bad model id cannot
   * wedge a render.
   */
  preferModel?: string;
  /**
   * Put offerings that accept reference images first, so a cheap text-only
   * model does not silently drop the character/place sheets.
   */
  preferReference?: boolean;
}

export interface ProviderRunResult {
  asset: AssetInfo;
  audio?: { bytes: Uint8Array; mime: string };
  binary?: { bytes: Uint8Array; mime: string };
  usage: Usage;
  cost: CallCost;
  offeringId: string;
  provider: string;
  model: string;
  voice?: string;
  attempts: number;
  durationMs: number;
  attemptLog: AttemptRecord[];
}

export class ProviderRouter {
  private readonly opts: RouterOptions;
  private readonly retry: RetryPolicy;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: RouterOptions) {
    this.opts = options;
    this.retry = options.retry ?? DEFAULT_RETRY_POLICY;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  get catalog(): Catalog {
    return this.opts.catalog;
  }

  /** Offerings that could serve this kind right now (enabled + key). */
  usableOfferings(kind: ProviderKind): Offering[] {
    return availableOfferings(this.opts.catalog, kind, {
      hasKey: (p) => this.opts.hasKey(p),
      providerEnabled: (p) => this.opts.providerEnabled(p),
    });
  }

  cloudOfferings(kind: ProviderKind): Offering[] {
    return this.usableOfferings(kind).filter((offering) =>
      this.opts.catalog.providers[offering.provider]?.requiresKey !== false &&
      this.opts.hasKey(offering.provider) &&
      this.opts.adapters[offering.api ?? this.opts.catalog.providers[offering.provider].api]?.kind === kind,
    );
  }

  private defaults(request: ProviderRequest, options: RunOptions): Offering[] {
    const kind = request.kind;
    const acceptsInput = (offering: Offering) => {
      if (options.onlyOfferingId && options.onlyOfferingId !== offering.id) return false;
      if (request.kind !== 'video') return true;
      const frames = Number(Boolean(request.firstFrame)) + Number(Boolean(request.lastFrame));
      const images = frames + (request.references?.length ?? 0);
      return (!frames || offering.capabilities.videoFrameInterpolation) &&
        images <= (offering.capabilities.videoReferenceImages ?? 0);
    };
    const offerings = this.usableOfferings(kind).filter(acceptsInput);
    if (!this.opts.modelRouting || kind === 'stock') return this.orderOfferings(offerings, options);
    const cloud = this.cloudOfferings(kind).filter(acceptsInput);
    const cloudIds = new Set(cloud.map((offering) => offering.id));
    const selected = this.opts.modelRouting()[kind];
    const ordered = this.orderOfferings([...cloud, ...offerings.filter((offering) => !cloudIds.has(offering.id))], options);
    const explicit = ordered.some((offering) =>
      Boolean(options.preferModel && offering.model === options.preferModel) ||
      Boolean(options.preferProvider && offering.provider === options.preferProvider),
    );
    if (explicit || !selected) return ordered;
    const preferred = cloud.find((offering) => offering.id === selected);
    return preferred ? [preferred, ...ordered.filter((offering) => offering !== preferred)] : ordered;
  }

  /**
   * Estimate before spending. Returns the provider that would be used first and
   * the estimate for it (failover providers are alternatives, not additive).
   */
  estimate(
    request: ProviderRequest,
    meta: {
      projectId?: string;
      action?: string;
      preferReference?: boolean;
      preferProvider?: string;
      preferModel?: string;
    } = {},
  ): {
    offering: Offering | null;
    estimate: ReturnType<typeof estimateCost> | null;
    available: boolean;
    reason?: string;
  } {
    const kind = request.kind;
    const offerings = this.defaults(request, meta);
    if (!offerings.length) {
      return {
        offering: null,
        estimate: null,
        available: false,
        reason: `No enabled ${kind} provider with an API key`,
      };
    }
    const offering = offerings[0];
    return { offering, estimate: estimateCost(offering, request), available: true };
  }

  /** Catalog order, optionally with reference-capable offerings promoted. */
  private orderOfferings(
    input: Offering[],
    options: { preferProvider?: string; preferModel?: string; preferReference?: boolean },
  ): Offering[] {
    const offerings = [...input];
    if (options.preferReference) {
      offerings.sort((a, b) => Number(Boolean(b.capabilities.reference)) - Number(Boolean(a.capabilities.reference)));
    }
    if (options.preferProvider) {
      offerings.sort((a, b) => {
        const aPreferred = a.provider === options.preferProvider ? 0 : 1;
        const bPreferred = b.provider === options.preferProvider ? 0 : 1;
        return aPreferred - bPreferred;
      });
    }
    if (options.preferModel) {
      // Sort is stable, so this only reorders inside the already-preferred group.
      offerings.sort((a, b) => {
        const aPreferred = a.model === options.preferModel ? 0 : 1;
        const bPreferred = b.model === options.preferModel ? 0 : 1;
        return aPreferred - bPreferred;
      });
    }
    return offerings;
  }

  /** Execute with per-provider retries and failover down the catalog order. */
  async run(request: ProviderRequest, options: RunOptions = {}): Promise<ProviderRunResult> {
    const kind = request.kind;
    const offerings = this.defaults(request, options);
    const action = options.action ?? kind;
    const projectId = options.projectId ?? null;

    if (!offerings.length) {
      throw new ProviderError({
        code: 'config',
        provider: '(none)',
        message: `No enabled ${kind} provider with an API key. Add one in Settings → API keys.`,
        retryable: false,
      });
    }

    const attemptLog: AttemptRecord[] = [];
    const failures: ProviderAggregateError['attempts'] = [];
    let lastError: ProviderError | null = null;
    const startedAt = this.now();

    for (const offering of offerings) {
      const provider = this.opts.catalog.providers[offering.provider];
      if (!provider) continue;
      const adapter = this.opts.adapters[offering.api ?? provider.api];
      if (!adapter) {
        lastError = new ProviderError({
          code: 'unsupported',
          provider: offering.provider,
          message: `No adapter for API "${offering.api ?? provider.api}"`,
          retryable: false,
        });
        failures.push({
          offeringId: offering.id,
          provider: offering.provider,
          attempt: 0,
          code: lastError.code,
          message: lastError.message,
        });
        continue;
      }

      const apiKey = this.opts.apiKeyFor(offering.provider) ?? '';
      const estimate = estimateCost(offering, request);
      const currency = currencyOf(offering.pricing);

      const maxAttempts = options.maxAttempts ?? this.retry.maxAttempts;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const controller = new AbortController();
        let timedOut = false;
        const onAbort = () => controller.abort();
        options.signal?.addEventListener('abort', onAbort, { once: true });
        const timeoutMs = offering.timeoutMs ?? provider.timeoutMs ?? this.opts.defaultTimeoutMs ?? 120_000;
        const timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

        try {
          const voice = request.kind === 'tts' && this.opts.modelRouting && options.preferProvider !== offering.provider
            ? provider.voices?.[0]?.id
            : undefined;
          const result = await adapter.run(request.kind === 'tts' && voice ? { ...request, voice } : request, {
            offering,
            provider,
            apiKey,
            signal: controller.signal,
            fetch: this.opts.fetch,
            now: this.now,
            requestId: `${offering.id}-${startedAt}-${attempt}`,
            meta: { projectId: options.projectId, action },
          });

          const actual = costFromUsage(offering, result.usage);
          const record: AttemptRecord = {
            projectId,
            action,
            kind,
            offeringId: offering.id,
            provider: offering.provider,
            model: offering.model,
            estimated: estimate.amount,
            actual,
            currency,
            units: result.usage.units ?? result.usage.outputTokens ?? null,
            unit: result.usage.unit ?? (result.usage.outputTokens != null ? 'tokens' : null),
            status: 'ok',
            errorCode: null,
            createdAt: this.now(),
          };
          attemptLog.push(record);
          this.opts.onAttempt?.(record);

          return {
            asset: toAsset(offering, result, this.now()),
            audio: result.audio,
            binary: result.binary,
            usage: result.usage,
            cost: { estimated: estimate.amount, actual, currency },
            offeringId: offering.id,
            provider: offering.provider,
            model: offering.model,
            voice: request.kind === 'tts' ? voice ?? request.voice : undefined,
            attempts: attempt,
            durationMs: this.now() - startedAt,
            attemptLog,
          };
        } catch (err) {
          clearTimeout(timer);
          options.signal?.removeEventListener('abort', onAbort);

          const effective = options.signal?.aborted
            ? new ProviderError({
                code: 'canceled',
                provider: offering.provider,
                message: 'Call cancelled',
                retryable: false,
              })
            : timedOut
              ? new ProviderError({
                  code: 'timeout',
                  provider: offering.provider,
                  message: 'Call timed out',
                })
              : normalizeError(err, offering.provider, controller.signal);

          lastError = effective;
          failures.push({
            offeringId: offering.id,
            provider: offering.provider,
            attempt,
            code: effective.code,
            message: effective.message,
          });
          const failed: AttemptRecord = {
            projectId,
            action,
            kind,
            offeringId: offering.id,
            provider: offering.provider,
            model: offering.model,
            estimated: estimate.amount,
            actual: 0,
            currency,
            units: null,
            unit: null,
            status: 'failed',
            errorCode: effective.code,
            createdAt: this.now(),
          };
          attemptLog.push(failed);
          this.opts.onAttempt?.(failed);
          this.opts.logger?.(`${offering.provider} attempt ${attempt} failed: ${effective.code} ${effective.message}`);

          if (effective.code === 'canceled') {
            throw effective;
          }
          // A model at capacity can take a long time to return 503 on every attempt.
          if (offering.provider === 'gemini' && effective.status === 503 &&
              /high demand/i.test(effective.detail ?? '') && offerings.at(-1) !== offering) {
            break;
          }
          if (!isRetryable(effective, this.retry) || attempt >= maxAttempts) {
            break; // move to the next enabled provider
          }
          await this.sleep(retryDelay(attempt, this.retry));
        } finally {
          clearTimeout(timer);
          options.signal?.removeEventListener('abort', onAbort);
        }
      }
    }

    const explanation = failures.find((failure) => failure.code === 'quota')?.message ?? lastError?.message;
    const message = explanation
      ? `All ${kind} providers failed. ${explanation}`
      : `No ${kind} provider could run the request`;
    throw new ProviderAggregateError(message, failures, lastError);
  }
}

function toAsset(offering: Offering, result: ProviderCallResult, now: number): AssetInfo {
  return {
    id: `${offering.id}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    kind: offering.kind,
    provider: offering.provider,
    model: offering.model,
    text: result.text,
    uri: result.asset?.uri,
    mime: result.asset?.mime,
    bytes: result.asset?.bytes,
    durationSec: result.asset?.durationSec,
    createdAt: now,
    meta: result.asset?.meta,
  };
}
