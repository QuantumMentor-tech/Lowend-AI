import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { migrate, appliedVersions, currentVersion } from '../../src/core/db/migrate';
import type { Migration } from '../../src/core/db/migrate';
import { openDatabase, transaction } from '../../src/core/db/sqlite';
import { MIGRATIONS } from '../../src/core/db/migrations';

/** Windows can hold a just-closed SQLite file for a moment; cleanup is best effort. */
function cleanupTemp(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {
    /* leave it to the OS temp cleaner */
  }
}

function tempDbPath(): { dir: string; file: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'lowend-db-'));
  return { dir, file: path.join(dir, 'test.db') };
}

describe('migration runner', () => {
  it('applies every migration once and records versions', () => {
    const { dir, file } = tempDbPath();
    try {
      const db = openDatabase(file);
      const first = migrate(db, MIGRATIONS);
      expect(first.applied).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
      expect(currentVersion(db)).toBe(19);
      expect(appliedVersions(db)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);

      const second = migrate(db, MIGRATIONS);
      expect(second.applied).toEqual([]);
      expect(currentVersion(db)).toBe(19);

      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as {
        name: string;
      }[];
      const names = tables.map((t) => t.name);
      expect(names).toContain('jobs');
      expect(names).toContain('job_steps');
      expect(names).toContain('step_cache');
      expect(names).toContain('schema_migrations');
      expect(names).toContain('projects');
      expect(names).toContain('cost_ledger');
      expect(names).toContain('scene_audio');
      expect(names).toContain('captions');
      expect(names).toContain('visual_assets');
      expect(names).toContain('visual_cache');
      expect(names).toContain('entity_profiles');
      expect(names).toContain('entity_assets');
      expect(names).toContain('render_stats');
      expect(names).toContain('renders');
      expect(names).toContain('my_styles');
      expect(names).toContain('scene_shots');
      expect(names).toContain('scene_overrides');
      expect(names).toContain('edit_queue');
      expect(names).toContain('music_plans');
      expect(names).toContain('seasons');
      expect(names).toContain('season_cast');
      expect(names).toContain('season_episodes');
      expect(names).toContain('batch_items');
      expect(names).toContain('batch_state');
      expect(names).toContain('format_plans');
      db.close();
    } finally {
      cleanupTemp(dir);
    }
  });

  it('rolls back a failing migration and does not record it', () => {
    const { dir, file } = tempDbPath();
    try {
      const db = openDatabase(file);
      const migrations: Migration[] = [
        {
          version: 1,
          name: 'ok',
          up(d) {
            d.exec('CREATE TABLE a (id INTEGER PRIMARY KEY)');
          },
        },
        {
          version: 2,
          name: 'broken',
          up(d) {
            d.exec('CREATE TABLE b (id INTEGER PRIMARY KEY)');
            throw new Error('boom');
          },
        },
      ];
      expect(() => migrate(db, migrations)).toThrow('boom');
      expect(appliedVersions(db)).toEqual([1]);
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
      expect(tables.map((t) => t.name)).not.toContain('b');
      db.close();
    } finally {
      cleanupTemp(dir);
    }
  });

  it('rejects duplicate or invalid migration versions', () => {
    const db = openDatabase(':memory:');
    const empty = (version: number): Migration => ({ version, name: 'x', up: () => undefined });
    expect(() => migrate(db, [empty(1), empty(1)])).toThrow(/duplicate/i);
    expect(() => migrate(db, [empty(0)])).toThrow(/invalid/i);
    db.close();
  });

  it('transaction() rolls back on throw', () => {
    const db = openDatabase(':memory:');
    db.exec('CREATE TABLE t (v TEXT)');
    expect(() =>
      transaction(db, () => {
        db.prepare('INSERT INTO t (v) VALUES (?)').run('x');
        throw new Error('nope');
      }),
    ).toThrow('nope');
    const rows = db.prepare('SELECT COUNT(*) AS n FROM t').get() as { n: number };
    expect(rows.n).toBe(0);
    db.close();
  });
});
