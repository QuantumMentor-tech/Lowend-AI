import fs from 'node:fs';
import path from 'node:path';
import type { ModelSettings } from '../../shared/models';

export function defaultModelSettings(): ModelSettings {
  return { folders: {}, comfyUiPath: '', ollamaModelsPath: '', hfTokenConfigured: false };
}

/** Model manager preferences live under userData/data, never beside the app. */
export class ModelSettingsStore {
  constructor(private readonly file: string) {}

  get(): ModelSettings {
    if (!fs.existsSync(this.file)) return defaultModelSettings();
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<ModelSettings>;
      const folders = raw.folders && typeof raw.folders === 'object' ? raw.folders : {};
      return {
        folders: Object.fromEntries(
          Object.entries(folders).filter(([, value]) => typeof value === 'string' && value.length > 0),
        ),
        comfyUiPath: typeof raw.comfyUiPath === 'string' ? raw.comfyUiPath : '',
        ollamaModelsPath: typeof raw.ollamaModelsPath === 'string' ? raw.ollamaModelsPath : '',
        hfTokenConfigured: raw.hfTokenConfigured === true,
      };
    } catch {
      return defaultModelSettings();
    }
  }

  update(patch: Partial<ModelSettings>): ModelSettings {
    const next = { ...this.get(), ...patch };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }
}
