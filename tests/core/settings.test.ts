import { describe, expect, it } from 'vitest';
import { defaultSettings, mergeSettings, normalizeSettings } from '../../src/core/settings/schema';
import { PROVIDERS, getProvider } from '../../src/core/settings/providers';
import { maskKey, redactSecrets } from '../../src/core/logging/redact';

describe('settings schema', () => {
  it('defaults to dark theme, English and the given output dir', () => {
    const settings = defaultSettings('C:/videos');
    expect(settings.theme).toBe('dark');
    expect(settings.language).toBe('en');
    expect(settings.outputDir).toBe('C:/videos');
    expect(settings.lastPage).toBe('new-video');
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

  it('keeps every navigable page id as lastPage', () => {
    for (const page of [
      'new-video',
      'projects',
      'seasons',
      'cast',
      'voice',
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
    expect(maskKey('sk-1234567890abcdef')).toBe('••••cdef');
    expect(maskKey('short')).toBe('••••');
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
});
