// Global cost ledger. Every provider attempt — successful or not — is recorded
// with the estimate that was shown to the user and the actual charge.
import type { Db } from '../db/sqlite';
import type { LedgerEntry, LedgerSnapshot, LedgerTotals } from '../../shared/providers';

export interface NewLedgerEntry {
  projectId: string | null;
  action: string;
  kind: string;
  provider: string;
  model: string;
  estimated: number;
  actual: number;
  currency: string;
  units?: number | null;
  unit?: string | null;
  status: 'ok' | 'failed';
  errorCode?: string | null;
  createdAt?: number;
}

interface LedgerRow {
  id: string;
  project_id: string | null;
  action: string;
  kind: string;
  provider: string;
  model: string;
  estimated: number;
  actual: number;
  currency: string;
  units: number | null;
  unit: string | null;
  status: string;
  error_code: string | null;
  created_at: number;
}

function toEntry(row: LedgerRow): LedgerEntry {
  return {
    id: row.id,
    projectId: row.project_id,
    action: row.action,
    kind: row.kind as LedgerEntry['kind'],
    provider: row.provider,
    model: row.model,
    estimated: row.estimated,
    actual: row.actual,
    currency: row.currency,
    units: row.units,
    unit: row.unit,
    status: row.status === 'ok' ? 'ok' : 'failed',
    errorCode: row.error_code,
    createdAt: row.created_at,
  };
}

export class CostLedger {
  constructor(private readonly db: Db) {}

  record(entry: NewLedgerEntry): LedgerEntry {
    const id = globalThis.crypto.randomUUID();
    const createdAt = entry.createdAt ?? Date.now();
    this.db
      .prepare(
        `INSERT INTO cost_ledger
           (id, project_id, action, kind, provider, model, estimated, actual, currency, units, unit, status, error_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.projectId,
        entry.action,
        entry.kind,
        entry.provider,
        entry.model,
        entry.estimated,
        entry.actual,
        entry.currency,
        entry.units ?? null,
        entry.unit ?? null,
        entry.status,
        entry.errorCode ?? null,
        createdAt,
      );
    return {
      id,
      projectId: entry.projectId,
      action: entry.action,
      kind: entry.kind as LedgerEntry['kind'],
      provider: entry.provider,
      model: entry.model,
      estimated: entry.estimated,
      actual: entry.actual,
      currency: entry.currency,
      units: entry.units ?? null,
      unit: entry.unit ?? null,
      status: entry.status,
      errorCode: entry.errorCode ?? null,
      createdAt,
    };
  }

  list(limit = 100, projectId?: string): LedgerEntry[] {
    const rows = projectId
      ? (this.db
          .prepare('SELECT * FROM cost_ledger WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
          .all(projectId, limit) as unknown as LedgerRow[])
      : (this.db
          .prepare('SELECT * FROM cost_ledger ORDER BY created_at DESC, rowid DESC LIMIT ?')
          .all(limit) as unknown as LedgerRow[]);
    return rows.map(toEntry);
  }

  totals(projectId?: string): LedgerTotals {
    const row = projectId
      ? (this.db
          .prepare(
            'SELECT COUNT(*) AS calls, COALESCE(SUM(estimated), 0) AS estimated, COALESCE(SUM(actual), 0) AS actual FROM cost_ledger WHERE project_id = ?',
          )
          .get(projectId) as { calls: number; estimated: number; actual: number })
      : (this.db
          .prepare(
            'SELECT COUNT(*) AS calls, COALESCE(SUM(estimated), 0) AS estimated, COALESCE(SUM(actual), 0) AS actual FROM cost_ledger',
          )
          .get() as { calls: number; estimated: number; actual: number });
    return {
      calls: row?.calls ?? 0,
      estimated: row?.estimated ?? 0,
      actual: row?.actual ?? 0,
      currency: 'USD',
    };
  }

  snapshot(limit = 50): LedgerSnapshot {
    return { rows: this.list(limit), totals: this.totals() };
  }

  /** Actual spend for a project since a build started (failed attempts count). */
  actualSince(projectId: string, since: number): number {
    const row = this.db
      .prepare(
        'SELECT COALESCE(SUM(actual), 0) AS actual FROM cost_ledger WHERE project_id = ? AND created_at >= ?',
      )
      .get(projectId, since) as { actual: number } | undefined;
    return row?.actual ?? 0;
  }
}
