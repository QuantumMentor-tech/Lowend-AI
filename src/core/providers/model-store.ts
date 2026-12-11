// Cache of provider model-list responses, with the fetch timestamp and the
// blocked-id list so the vault can show what was hidden.
import type { Db } from '../db/sqlite';
import type { ModelDetection } from './models';

export class ProviderModelStore {
  constructor(private readonly db: Db) {}

  save(detection: ModelDetection): void {
    this.db
      .prepare(
        'INSERT INTO provider_models (provider, models_json, blocked_json, source, message, fetched_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(provider) DO UPDATE SET models_json = excluded.models_json,' +
          ' blocked_json = excluded.blocked_json, source = excluded.source,' +
          ' message = excluded.message, fetched_at = excluded.fetched_at',
      )
      .run(
        detection.provider,
        JSON.stringify(detection.models),
        JSON.stringify(detection.blocked),
        detection.source,
        detection.message,
        detection.fetchedAt,
      );
  }

  get(provider: string): ModelDetection | null {
    const row = this.db
      .prepare('SELECT * FROM provider_models WHERE provider = ?')
      .get(provider) as
      | {
          provider: string;
          models_json: string;
          blocked_json: string;
          source: string;
          message: string;
          fetched_at: number;
        }
      | undefined;
    if (!row) return null;
    const parse = (raw: string): string[] => {
      try {
        const value = JSON.parse(raw);
        return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
      } catch {
        return [];
      }
    };
    return {
      ok: row.source === 'endpoint',
      provider: row.provider,
      source: row.source as ModelDetection['source'],
      models: parse(row.models_json),
      blocked: parse(row.blocked_json),
      message: row.message,
      fetchedAt: row.fetched_at,
    };
  }
}
