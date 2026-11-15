// settings.json lives in userData. Writes are atomic (tmp file + rename) so a
// crash mid-write cannot leave a truncated file behind.
import fs from 'node:fs';
import path from 'node:path';
import { mergeSettings, normalizeSettings } from '../src/core/settings/schema';
import type { AppSettings } from '../src/shared/types';

export class SettingsStore {
  private state: AppSettings;
  private readonly file: string;
  private readonly defaultOutputDir: string;

  constructor(file: string, defaultOutputDir: string) {
    this.file = file;
    this.defaultOutputDir = defaultOutputDir;
    this.state = normalizeSettings(null, defaultOutputDir);
  }

  load(): AppSettings {
    let raw: unknown = null;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      raw = null;
    }
    const next = normalizeSettings(raw, this.defaultOutputDir);
    if (JSON.stringify(next) !== JSON.stringify(raw)) this.persist(next);
    this.state = next;
    return next;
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

  private persist(state: AppSettings): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, this.file);
  }
}
