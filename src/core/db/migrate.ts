// Minimal, dependency-free migration runner.
//
// Migrations are ordered TypeScript modules. Each runs once, inside a
// transaction, and is recorded in schema_migrations. Re-running is a no-op, so
// both the main process and the worker can call migrate() safely at boot.
import type { Db } from './sqlite';
import { transaction } from './sqlite';

export interface Migration {
  version: number;
  name: string;
  up(db: Db): void;
}

export interface MigrateResult {
  applied: number[];
  current: number;
}

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);
`;

export function appliedVersions(db: Db): number[] {
  const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as { version: number }[];
  return rows.map((r) => r.version);
}

export function currentVersion(db: Db): number {
  const versions = appliedVersions(db);
  return versions.length ? versions[versions.length - 1] : 0;
}

/** Apply every pending migration in version order. Throws on a bad migration set. */
export function migrate(db: Db, migrations: readonly Migration[], now: () => number = Date.now): MigrateResult {
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const seen = new Set<number>();
  for (const m of sorted) {
    if (!Number.isInteger(m.version) || m.version <= 0) throw new Error(`invalid migration version: ${m.version}`);
    if (seen.has(m.version)) throw new Error(`duplicate migration version: ${m.version}`);
    seen.add(m.version);
  }

  db.exec(CREATE_TABLE);
  const done = new Set(appliedVersions(db));
  const applied: number[] = [];

  for (const m of sorted) {
    if (done.has(m.version)) continue;
    transaction(db, () => {
      m.up(db);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        m.version,
        m.name,
        now(),
      );
    });
    applied.push(m.version);
  }

  return { applied, current: Math.max(0, ...appliedVersions(db)) };
}
