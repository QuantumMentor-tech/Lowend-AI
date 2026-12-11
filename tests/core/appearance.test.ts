import { describe, expect, it } from 'vitest';
import { contrastRatio, isContrastReadable } from '../../src/core/settings/contrast';
import { defaultSettings } from '../../src/core/settings/schema';
import { validateSettings } from '../../src/core/settings/validate';

describe('Appearance Settings & WCAG Contrast Checker', () => {
  it('allows readable background + text combinations (>= 4.5:1)', () => {
    const ratio = contrastRatio('#0f172a', '#f8fafc');
    expect(ratio).toBeGreaterThan(15);

    const check = isContrastReadable('#0f172a', '#f8fafc');
    expect(check.ok).toBe(true);

    const settings = defaultSettings('C:/out');
    expect(validateSettings(settings)).toEqual([]);
  });

  it('blocks unreadable low-contrast combinations (< 4.5:1)', () => {
    const check = isContrastReadable('#222222', '#333333');
    expect(check.ok).toBe(false);
    expect(check.message).toContain('Unreadable contrast ratio');

    const settings = defaultSettings('C:/out');
    settings.appearance = {
      backgroundColor: '#ffffff',
      textColor: '#e5e7eb', // very light gray on white -> unreadable
      accentColor: '#3b82f6',
      toggleStyle: 'square',
    };
    const errors = validateSettings(settings);
    expect(errors.some((e) => e.includes('Unreadable contrast ratio'))).toBe(true);
  });
});
