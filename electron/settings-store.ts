// config/config.json lives under the writable data root. Writes are atomic
// (tmp file + rename) so a crash mid-write cannot leave a truncated file behind.
// Reads run the schema migration, so a file from an older build upgrades in place.
import fs from 'node:fs';
import path from 'node:path';
import { mergeSettings, migrateConfig, normalizeSettings } from '../src/core/settings/schema';
import type { AppSettings } from '../src/shared/types';

export interface LoadedSettings {
  settings: AppSettings;
  migratedFrom: number | null;
  issues: string[];
}

export class SettingsStore {
  private state: AppSettings;
  private readonly file: string;
  private readonly defaultOutputDir: string;
  private lastLoad: LoadedSettings;

  constructor(file: string, defaultOutputDir: string) {
    this.file = file;
    this.defaultOutputDir = defaultOutputDir;
    this.state = normalizeSettings(null, defaultOutputDir);
    this.lastLoad = { settings: this.state, migratedFrom: null, issues: [] };
  }

  load(): AppSettings {
    let raw: unknown = null;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      raw = null;
    }
    const migration = migrateConfig(raw);
    const next = normalizeSettings(migration.raw, this.defaultOutputDir);
    const changed = JSON.stringify(next) !== JSON.stringify(raw);
    if (changed) this.persist(next);
    this.state = next;
    this.lastLoad = {
      settings: next,
      migratedFrom: migration.migrated ? migration.from : null,
      issues: migration.issues,
    };
    return next;
  }

  /** What the last load found, for the Setup page. */
  loadReport(): LoadedSettings {
    return this.lastLoad;
  }

  get(): AppSettings {
    return { ...this.state };
  }

  update(patch: unknown): AppSettings {
    const next = mergeSettings(this.state, patch);
    this.persist(next);
    this.state = next;
    return { ...next };
  }

  /** Path of the config file, so Setup and Storage can show it. */
  filePath(): string {
    return this.file;
  }

  private persist(state: AppSettings): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, this.file);
  }
}
