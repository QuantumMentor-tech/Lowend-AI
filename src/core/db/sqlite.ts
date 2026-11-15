// Thin wrapper around Node's built-in SQLite (node:sqlite, Node >= 22.5).
// No native module to compile, which keeps Electron and CI simple.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

export interface OpenOptions {
  readOnly?: boolean;
}

/** Open (and by default create) a SQLite database file. Throws on failure. */
export function openDatabase(file: string, opts: OpenOptions = {}): Db {
  if (!opts.readOnly) mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, opts.readOnly ? { readOnly: true } : {});
  if (!opts.readOnly) {
    // WAL lets the UI read while the worker writes; NORMAL is durable enough
    // for a resumable queue and much faster than FULL.
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  return db;
}

/** Run fn inside BEGIN IMMEDIATE / COMMIT, rolling back on throw. */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      /* the transaction was already aborted */
    }
    throw err;
  }
}

export function sqliteVersion(db: Db): string {
  const row = db.prepare('SELECT sqlite_version() AS v').get() as { v: string } | undefined;
  return row?.v ?? 'unknown';
}
