import { describe, expect, it } from 'vitest';
import {
  buildQuickStartPdfBuffer,
  estimateWhatItCosts,
  SAMPLE_PROJECTS,
  TROUBLESHOOTING_ROWS,
} from '../../src/core/onboarding';

describe('onboarding core', () => {
  it('provides sample projects for local, cloud, and studio modes', () => {
    const modes = new Set(SAMPLE_PROJECTS.map((s) => s.mode));
    expect(modes.has('local')).toBe(true);
    expect(modes.has('cloud')).toBe(true);
    expect(modes.has('studio')).toBe(true);
  });

  it('includes real provider error codes in troubleshooting rows', () => {
    const codes = new Set(TROUBLESHOOTING_ROWS.map((r) => r.code));
    for (const expected of ['auth', 'quota', 'rate_limit', 'content_policy', 'timeout', 'network']) {
      expect(codes.has(expected as never)).toBe(true);
    }
  });

  it('computes $0 local costs and scaled cloud estimates', () => {
    const local = estimateWhatItCosts({ durationMinutes: 3, scenesCount: 12, resolution: '1080p', mode: 'local' });
    expect(local.totalUsd).toEqual([0, 0]);

    const hybrid = estimateWhatItCosts({ durationMinutes: 3, scenesCount: 12, resolution: '1080p', mode: 'hybrid' });
    const cloud = estimateWhatItCosts({ durationMinutes: 3, scenesCount: 12, resolution: '1080p', mode: 'cloud' });
    expect(hybrid.totalUsd[1]).toBeGreaterThan(0);
    expect(cloud.totalUsd[0]).toBeGreaterThan(hybrid.totalUsd[1]);
  });

  it('builds a valid standalone Quick-Start PDF buffer', () => {
    const buf = buildQuickStartPdfBuffer('0.2.0');
    const text = buf.toString('utf8');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('Lowend AI Video v0.2.0');
    expect(text.trim().endsWith('%%EOF')).toBe(true);
  });
});
