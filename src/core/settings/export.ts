import type { AppSettings } from '../../shared/types';

const SECRET_KEY = /(api[-_]?key|token|secret|password|key$)/i;

/** Deep-clone settings and strip any secret-looking field before export. */
export function settingsExportPayload(settings: AppSettings): {
  kind: 'lowend-settings';
  version: 1;
  settings: AppSettings;
} {
  const clone = structuredClone(settings) as unknown as Record<string, unknown>;
  const scrub = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) scrub(item);
      return;
    }
    for (const key of Object.keys(value)) {
      if (SECRET_KEY.test(key)) delete (value as Record<string, unknown>)[key];
      else scrub((value as Record<string, unknown>)[key]);
    }
  };
  scrub(clone);
  return { kind: 'lowend-settings', version: 1, settings: clone as unknown as AppSettings };
}
