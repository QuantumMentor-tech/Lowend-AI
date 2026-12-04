import { describe, expect, it } from 'vitest';
import type { AppSettings } from '../../src/shared/types';
import { defaultSettings, mergeSettings, migrateConfig, normalizeSettings, SETTINGS_VERSION } from '../../src/core/settings/schema';
import { PROVIDERS, getProvider } from '../../src/core/settings/providers';
import { maskKey, redactSecrets } from '../../src/core/logging/redact';
import { validateSettings } from '../../src/core/settings/validate';
import { settingsExportPayload } from '../../src/core/settings/export';

describe('settings schema', () => {
  it('defaults to dark theme, English and the given output dir', () => {
    const settings = defaultSettings('C:/videos');
    expect(settings.theme).toBe('dark');
    expect(settings.language).toBe('en');
    expect(settings.outputDir).toBe('C:/videos');
    expect(settings.lastPage).toBe('new-video');
    expect(settings.schemaVersion).toBe(SETTINGS_VERSION);
    expect(settings.storage.cacheCapBytes).toBeGreaterThan(0);
  });

  it('coerces invalid values instead of throwing', () => {
    const settings = normalizeSettings(
      { theme: 'neon', language: 'klingon', outputDir: '', lastPage: 'nope' },
      'C:/fallback',
    );
    expect(settings.theme).toBe('dark');
    expect(settings.language).toBe('en');
    expect(settings.outputDir).toBe('C:/fallback');
    expect(settings.lastPage).toBe('new-video');
    expect(normalizeSettings(null, 'C:/x').outputDir).toBe('C:/x');
    expect(normalizeSettings(42, 'C:/x').theme).toBe('dark');
  });

  it('migrates a v1 config without losing values', () => {
    const legacy = { version: 1, theme: 'light', language: 'en', outputDir: 'D:/vids', lastPage: 'projects' };
    const result = migrateConfig(legacy);
    expect(result.from).toBe(1);
    expect(result.to).toBe(SETTINGS_VERSION);
    expect(result.migrated).toBe(true);
    expect(result.raw?.theme).toBe('light');
    const settings = normalizeSettings(legacy, 'C:/fallback');
    expect(settings.theme).toBe('light');
    expect(settings.outputDir).toBe('D:/vids');
    expect(settings.schemaVersion).toBe(SETTINGS_VERSION);
  });

  it('treats an unversioned file as v1 and keeps it readable', () => {
    const result = migrateConfig({ theme: 'light' });
    expect(result.to).toBe(SETTINGS_VERSION);
    expect(result.raw?.theme).toBe('light');
    expect(normalizeSettings({ theme: 'light' }, 'C:/x').theme).toBe('light');
  });

  it('keeps a config from a newer version but reports it', () => {
    const result = migrateConfig({ schemaVersion: 99, theme: 'light' });
    expect(result.migrated).toBe(false);
    expect(result.issues[0]).toContain('newer version');
    expect(result.raw?.theme).toBe('light');
  });

  it('clamps the cache cap to a sane range', () => {
    expect(normalizeSettings({ storage: { cacheCapBytes: 1 } }, 'C:/x').storage.cacheCapBytes).toBe(64 * 1024 * 1024);
    expect(normalizeSettings({ storage: { cacheCapBytes: 1e15 } }, 'C:/x').storage.cacheCapBytes).toBe(
      500 * 1024 * 1024 * 1024,
    );
    expect(normalizeSettings({ storage: { cacheCapBytes: 'nope' } }, 'C:/x').storage.cacheCapBytes).toBe(
      2 * 1024 * 1024 * 1024,
    );
  });

  it('keeps every navigable page id as lastPage', () => {
    for (const page of [
      'new-video',
      'projects',
      'seasons',
      'cast',
      'voice',
      'models',
      'setup',
      'settings',
      'how-to-use',
      'batch',
    ]) {
      expect(normalizeSettings({ lastPage: page }, 'C:/x').lastPage).toBe(page);
    }
  });

  it('merges a patch and ignores unknown keys', () => {
    const base = defaultSettings('C:/videos');
    const next = mergeSettings(base, { theme: 'light', language: 'en', hacked: true });
    expect(next.theme).toBe('light');
    expect(next.outputDir).toBe('C:/videos');
    expect('hacked' in next).toBe(false);
  });

  it('exposes providers for the API keys page', () => {
    expect(PROVIDERS.length).toBeGreaterThan(0);
    expect(getProvider('openai')?.label).toBe('OpenAI');
    expect(getProvider('nope')).toBeUndefined();
  });
});

describe('redaction', () => {
  it('masks keys down to the last four characters without exposing the rest', () => {
    expect(maskKey('sk-1234567890abcdef')).toBe('\u2022\u2022\u2022\u2022cdef');
    expect(maskKey('short')).toBe('\u2022\u2022\u2022\u2022');
  });

  it('strips key-like tokens and explicit secrets from log text', () => {
    const text = 'key sk-abcdefgh12345678 and r8_abcdefgh1234 and Bearer abc.def.ghi';
    const out = redactSecrets(text);
    expect(out).not.toContain('sk-abcdefgh12345678');
    expect(out).not.toContain('r8_abcdefgh1234');
    expect(out).toContain('[redacted]');
  });

  it('redacts a literal secret even without a known prefix', () => {
    expect(redactSecrets('value=my-very-secret', ['my-very-secret'])).toBe('value=[redacted]');
  });

  it('fills Settings D defaults and validates ranges, URLs and paths', () => {
    const settings = defaultSettings('C:/videos');
    expect(settings.render.resolution).toBe('1080p');
    expect(settings.render.encoder).toBe('auto');
    expect(settings.images.timeoutSec).toBeGreaterThan(0);
    expect(settings.audio.voiceDevice).toBe('cpu');
    expect(settings.backup.notifyWhenDone).toBe(true);

    const bad = structuredClone(settings);
    bad.images.engineUrl = 'javascript:alert(1)';
    bad.images.width = 1;
    bad.audio.musicVolume = 500;
    bad.render.titleFontPath = 'relative.ttf';
    const errors = validateSettings(bad);
    expect(errors.join(' ')).toContain('Image engine URL');
    expect(errors.join(' ')).toContain('Image width/height');
    expect(errors.join(' ')).toContain('Music volume');
    expect(errors.join(' ')).toContain('Title font');

    const normalized = normalizeSettings(
      { images: { engineUrl: 'http://example.com', width: 1 }, audio: { musicVolume: 900 }, render: { resolution: '8k' } },
      'C:/videos',
    );
    expect(normalized.images.engineUrl).toBe('http://127.0.0.1:8188');
    expect(normalized.images.width).toBe(64);
    expect(normalized.audio.musicVolume).toBe(100);
    expect(normalized.render.resolution).toBe('1080p');
  });

  it('never exports secret-looking settings fields', () => {
    const settings = defaultSettings('C:/videos') as AppSettings & {
      apiKey?: string;
      images: AppSettings['images'] & { pixabayKey?: string };
    };
    settings.apiKey = 'sk-should-not-export';
    settings.images.pixabayKey = 'pixabay-should-not-export';
    const payload = settingsExportPayload(settings);
    const text = JSON.stringify(payload);
    expect(text).not.toContain('should-not-export');
    expect(text).not.toContain('pixabayKey');
  });
});
