// Wires the pure provider layer to Electron: catalog on disk, decrypted keys,
// the SQLite cost ledger and the three AI features.
import { existsSync, readFileSync } from 'node:fs';
import type { Db } from '../src/core/db/sqlite';
import { CostEstimator, CostLedger } from '../src/core/costs';
import { writeScript } from '../src/core/ai/scriptWriter';
import { runHookDoctor } from '../src/core/ai/hookDoctor';
import { improveScript } from '../src/core/ai/improveScript';
import { parseCatalog } from '../src/core/providers/catalog';
import { buildAdapters } from '../src/core/providers/registry';
import { ProviderRouter } from '../src/core/providers/router';
import { audioDurationSec } from '../src/core/audio';
import { createEdgeSynth, createKokoroSynth } from './tts-synth';
import { ROUTED_TASKS } from '../src/shared/providers';
import type {
  AiAction,
  AiEstimate,
  AuditionResult,
  Catalog,
  CatalogView,
  HookDoctorInput,
  HookDoctorResult,
  ImproveScriptInput,
  ImproveScriptResult,
  LedgerSnapshot,
  ModelDetection,
  ModelRouting,
  Offering,
  ScriptWriterInput,
  WriteScriptResult,
} from '../src/shared/providers';

export interface AiServiceOptions {
  db: Db;
  bundledCatalogPath: string;
  userCatalogPath: string;
  hasKey(provider: string): boolean;
  apiKeyFor(provider: string): string | null;
  providerEnabled?(provider: string): boolean;
  modelRouting?(): ModelRouting;
  /** Called after every completed provider attempt, successful or not. */
  onCostRecorded?(actualUsd: number): void;
  log(message: string): void;
}

interface LoadedCatalog {
  catalog: Catalog;
  issues: string[];
  source: 'bundled' | 'user' | 'empty';
}

const EMPTY_CATALOG: Catalog = { version: 0, currency: 'USD', updatedAt: '', providers: {}, offerings: [] };

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * A user copy of catalog.json in the user-data folder wins over the bundled one,
 * so prices and model ids can be edited without a rebuild. A broken edit falls
 * back to the bundled catalog instead of leaving the app without models.
 */
export function loadCatalog(bundledPath: string, userPath: string, log: (m: string) => void): LoadedCatalog {
  const fromUser = (() => {
    if (!existsSync(userPath)) return null;
    try {
      const parsed = parseCatalog(readJson(userPath));
      if (parsed.catalog.offerings.length === 0) {
        log(`user catalog at ${userPath} has no usable offerings; using the bundled catalog`);
        for (const issue of parsed.issues.slice(0, 10)) log(`catalog: ${issue}`);
        return null;
      }
      for (const issue of parsed.issues) log(`catalog: ${issue}`);
      return { ...parsed, source: 'user' as const };
    } catch (err) {
      log(`could not read user catalog: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  })();
  if (fromUser) return { catalog: fromUser.catalog, issues: fromUser.issues, source: 'user' };

  try {
    const parsed = parseCatalog(readJson(bundledPath));
    for (const issue of parsed.issues) log(`catalog: ${issue}`);
    return { catalog: parsed.catalog, issues: parsed.issues, source: 'bundled' };
  } catch (err) {
    log(`could not read bundled catalog: ${err instanceof Error ? err.message : String(err)}`);
    return { catalog: EMPTY_CATALOG, issues: ['catalog unavailable'], source: 'empty' };
  }
}

export class AiService {
  readonly catalog: Catalog;
  readonly catalogIssues: string[];
  readonly catalogSource: LoadedCatalog['source'];
  private readonly routerInstance: ProviderRouter;
  private readonly ledger: CostLedger;
  private readonly estimator: CostEstimator;
  private readonly hasKey: (provider: string) => boolean;
  private readonly apiKeyFor: (provider: string) => string | null;
  private readonly providerEnabled: (provider: string) => boolean;
  private readonly baseOfferings: Offering[];
  private readonly detection = new Map<string, ModelDetection>();
  private readonly modelRouting: () => ModelRouting;

  constructor(options: AiServiceOptions) {
    const loaded = loadCatalog(options.bundledCatalogPath, options.userCatalogPath, options.log);
    this.catalog = loaded.catalog;
    this.baseOfferings = loaded.catalog.offerings;
    this.catalogIssues = loaded.issues;
    this.catalogSource = loaded.source;
    this.hasKey = options.hasKey;
    this.apiKeyFor = options.apiKeyFor;
    this.providerEnabled = options.providerEnabled ?? (() => true);
    this.modelRouting = options.modelRouting ?? (() => ({}));

    this.ledger = new CostLedger(options.db);
    this.routerInstance = new ProviderRouter({
      catalog: this.catalog,
      adapters: buildAdapters({
        edge: createEdgeSynth((message) => options.log(message)),
        kokoro: createKokoroSynth((message) => options.log(message)),
      }),
      hasKey: (provider) => options.hasKey(provider),
      apiKeyFor: (provider) => options.apiKeyFor(provider),
      providerEnabled: (provider) => this.providerEnabled(provider),
      modelRouting: this.modelRouting,
      fetch: (url, init) => fetch(url, init),
      onAttempt: (record) => {
        this.ledger.record({
          projectId: record.projectId,
          action: record.action,
          kind: record.kind,
          provider: record.provider,
          model: record.model,
          estimated: record.estimated,
          actual: record.actual,
          currency: record.currency,
          units: record.units,
          unit: record.unit,
          status: record.status,
          errorCode: record.errorCode,
          createdAt: record.createdAt,
        });
        if (Number.isFinite(record.actual) && record.actual > 0) {
          options.onCostRecorded?.(Math.round(record.actual * 100) / 100);
        }
      },
      logger: options.log,
    });
    this.estimator = new CostEstimator(this.routerInstance);
  }

  estimate(action: AiAction, input: unknown): AiEstimate {
    return this.estimator.estimate(action, input);
  }

  /** Exposed for services (visuals) that need the same router + readiness rules. */
  get router(): ProviderRouter {
    return this.routerInstance;
  }

  usableOfferings(kind: 'stock' | 'image' | 'tts' | 'llm' | 'music' | 'sfx' | 'video'): unknown[] {
    return this.routerInstance.usableOfferings(kind);
  }

  /** One short line through one voice, for the Voice Studio preview. */
  async audition(input: { provider: string; voice: string; speed: number; text?: string }): Promise<AuditionResult> {
    const text = (input.text ?? '').trim() || 'The lantern glowed in the fog, and the sea went quiet.';
    const result = await this.routerInstance.run(
      { kind: 'tts', text, voice: input.voice, speed: input.speed },
      { projectId: 'audition', action: 'audition', preferProvider: input.provider },
    );
    if (!result.audio) {
      return {
        ok: false,
        provider: result.provider,
        voice: input.voice,
        mime: 'audio/wav',
        dataBase64: '',
        durationSec: 0,
        error: 'The provider returned no audio',
      };
    }
    return {
      ok: true,
      provider: result.provider,
      voice: input.voice,
      mime: result.audio.mime,
      dataBase64: Buffer.from(result.audio.bytes).toString('base64'),
      durationSec: Math.round((audioDurationSec(result.audio.bytes) ?? 0) * 100) / 100,
    };
  }

  /** One image for Setup > Style previews, using the best available image provider. */
  async stylePreview(prompt: string, negative: string): Promise<{ mime: string; bytes: Uint8Array }> {
    const result = await this.routerInstance.run(
      {
        kind: 'image',
        prompt: `${prompt} Avoid: ${negative}`,
        aspect: '16:9',
        count: 1,
      },
      { projectId: 'style-previews', action: 'style-preview' },
    );
    if (!result.binary) throw new Error('The image provider returned no picture.');
    return { mime: result.binary.mime, bytes: result.binary.bytes };
  }

  /** Provider keys for the worker (memory only, never written by it). */
  allKeys(providers: readonly string[]): Record<string, string> {
    const keys: Record<string, string> = {};
    for (const provider of providers) {
      const key = this.apiKeyFor(provider);
      if (key) keys[provider] = key;
    }
    return keys;
  }

  writeScript(input: ScriptWriterInput): Promise<WriteScriptResult> {
    return writeScript(this.routerInstance, input);
  }

  hookDoctor(input: HookDoctorInput): Promise<HookDoctorResult> {
    return runHookDoctor(this.routerInstance, input);
  }

  improveScript(input: ImproveScriptInput): Promise<ImproveScriptResult> {
    return improveScript(this.routerInstance, input);
  }

  catalogView(): CatalogView {
    const providerIds = Object.keys(this.catalog.providers);
    return {
      catalog: this.catalog,
      configuredProviders: providerIds.filter((id) => (this.hasKey(id) || this.catalog.providers[id]?.requiresKey === false) && this.providerEnabled(id)),
      enabledProviders: providerIds.filter((id) => this.catalog.providers[id]?.enabled),
      modelRouting: Object.fromEntries(ROUTED_TASKS.map((kind) => {
        const options = this.routerInstance.cloudOfferings(kind);
        const automatic = options[0]?.id ?? null;
        const requested = this.modelRouting()[kind];
        return [kind, { options, automatic, selected: options.find((entry) => entry.id === requested)?.id ?? automatic }];
      })),
    };
  }

  setModelDetection(provider: string, result: ModelDetection | null): void {
    if (result?.ok) this.detection.set(provider, result);
    else this.detection.delete(provider);
    const retained = this.baseOfferings.filter((offering) => {
      const listed = this.detection.get(offering.provider);
      return !listed || listed.models.includes(offering.model);
    });
    const known = new Set(this.baseOfferings.map(({ provider: id, kind, model }) => `${id}:${kind}:${model}`));
    const extra = [...this.detection.values()].flatMap((entry) => entry.offerings ?? [])
      .filter(({ provider: id, kind, model }) => !known.has(`${id}:${kind}:${model}`))
      .sort((a, b) => (b.capabilities.contextTokens ?? 0) - (a.capabilities.contextTokens ?? 0) || a.id.localeCompare(b.id));
    this.catalog.offerings = [...retained, ...extra];
  }

  ledgerSnapshot(limit = 50): LedgerSnapshot {
    return this.ledger.snapshot(Math.max(1, Math.min(500, limit)));
  }
}
