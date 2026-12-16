import { describe, expect, it } from 'vitest';
import { PACING_SCENES, planVisuals, promptForVariant } from '../../src/core/visuals/pacing';
import { cameraFilter, cameraForScene } from '../../src/core/visuals/camera';
import { buildImagePrompt, copyPromptText } from '../../src/core/visuals/prompt';
import { estimateVisuals, assertComplete, resolveSource } from '../../src/core/visuals/service';
import type { VisualSceneInput, VisualSettings } from '../../src/shared/visuals';
import type { ProviderRouter } from '../../src/core/providers/router';

const SETTINGS: VisualSettings = { pacing: 'fast', source: 'auto', aspect: '16:9', mood: 'calm' };

function scene(idx: number, imgPrompt = '', narration = 'A quiet line of narration.'): VisualSceneInput {
  return { idx, chapter: 'One', narration, imgPrompt, mood: '' };
}

describe('pacing plan', () => {
  it('uses one picture per scene when fast', () => {
    const plan = planVisuals([scene(0), scene(1), scene(2)], { ...SETTINGS, pacing: 'fast' });
    expect(plan.pictureCount).toBe(3);
    expect(plan.groups.map((g) => g.scenes.length)).toEqual([1, 1, 1]);
  });

  it('covers two scenes with one picture and a close-up variant when normal', () => {
    const plan = planVisuals([scene(0), scene(1), scene(2)], { ...SETTINGS, pacing: 'normal' });
    expect(plan.pictureCount).toBe(2);
    expect(plan.groups[0].scenes.map((s) => s.variant)).toEqual(['wide', 'close']);
    expect(plan.sceneMap[1]).toMatchObject({ group: 0, variant: 'close' });
  });

  it('covers three scenes when calm, ending with a pan', () => {
    const plan = planVisuals([scene(0), scene(1), scene(2), scene(3)], { ...SETTINGS, pacing: 'calm' });
    expect(plan.pictureCount).toBe(2);
    expect(plan.groups[0].scenes.map((s) => s.variant)).toEqual(['wide', 'close', 'pan']);
    expect(plan.sceneMap[2].variant).toBe('pan');
  });

  it('always gives a scene with its own [IMG:] its own picture', () => {
    const scenes = [scene(0), scene(1, 'a red door in the rain'), scene(2)];
    const plan = planVisuals(scenes, { ...SETTINGS, pacing: 'calm' });
    // The own-prompt scene must be the anchor of its group.
    const ownGroup = plan.sceneMap[1].group;
    expect(plan.groups[ownGroup].ownPrompt).toBe(true);
    expect(plan.groups[ownGroup].prompt).toBe('a red door in the rain');
    expect(plan.groups[ownGroup].scenes[0].idx).toBe(1);
  });

  it('never leaves a scene without a picture (property check)', () => {
    for (const pacing of ['fast', 'normal', 'calm'] as const) {
      for (const source of ['auto', 'stock', 'ai'] as const) {
        for (let count = 0; count <= 7; count++) {
          const scenes = Array.from({ length: count }, (_, i) =>
            scene(i, i % 3 === 0 && i > 0 ? 'own ' + i : '', i % 2 === 0 ? '' : 'Narration ' + i),
          );
          const plan = planVisuals(scenes, { ...SETTINGS, pacing, source });
          expect(Object.keys(plan.sceneMap)).toHaveLength(count);
          for (const s of scenes) {
            const mapping = plan.sceneMap[s.idx];
            expect(mapping).toBeDefined();
            expect(plan.groups[mapping.group]).toBeDefined();
            expect(plan.groups[mapping.group].scenes.some((sc) => sc.idx === s.idx)).toBe(true);
          }
          // Picture count matches the pacing ceiling, never more than scenes.
          expect(plan.pictureCount).toBeLessThanOrEqual(Math.max(1, Math.ceil(count / 1)));
          expect(plan.pictureCount).toBeGreaterThanOrEqual(count === 0 ? 0 : 1);
        }
      }
    }
  });

  it('produces an empty plan for no scenes', () => {
    const plan = planVisuals([], SETTINGS);
    expect(plan.groups).toEqual([]);
    expect(plan.pictureCount).toBe(0);
  });

  it('exposes the pacing sizes', () => {
    expect(PACING_SCENES).toEqual({ fast: 1, normal: 2, calm: 3 });
  });
});

describe('camera moves', () => {
  it('maps mood words to sensible moves', () => {
    expect(cameraForScene('calm and sleepy', 'wide')).toBe('zoom-in');
    expect(cameraForScene('dark, suspenseful', 'wide')).toBe('pan-right');
    expect(cameraForScene('epic adventure', 'wide')).toBe('drift-up');
    expect(cameraForScene('', 'close')).toBe('zoom-in');
    expect(cameraForScene('', 'pan')).toBe('pan-left');
  });

  it('emits ffmpeg zoompan filters with the requested size', () => {
    const filter = cameraFilter('zoom-in', { width: 1280, height: 720, fps: 30 });
    expect(filter).toContain('zoompan');
    expect(filter).toContain('s=1280x720');
    expect(filter).toContain('fps=30');
    expect(cameraFilter('zoom-out', { width: 720, height: 1280 })).toContain('1.25-0.25*min(on/239,1)');
    expect(cameraFilter('pan-left', { width: 1280, height: 720 })).toContain('(iw-iw/zoom)*(1-min(on/239,1))');
    expect(cameraFilter('zoom-in', { width: 1280, height: 720, fps: 24, durationSec: 26.4 }))
      .toContain('0.25*min(on/633,1)');
    expect(cameraFilter('none', { width: 1280, height: 720 })).toContain('scale=1280:720');
  });
});

describe('prompts', () => {
  it('adds style and aspect guidance', () => {
    const prompt = buildImagePrompt('a lighthouse at dusk', { ...SETTINGS, aspect: '9:16' });
    expect(prompt).toContain('a lighthouse at dusk');
    expect(prompt).toContain('9:16');
    expect(prompt).toContain('no watermark');
  });

  it('builds close-up and pan variants', () => {
    expect(promptForVariant('a door', 'close')).toContain('Close-up');
    expect(promptForVariant('a door', 'pan')).toContain('room to pan');
    expect(promptForVariant('a door', 'wide')).toBe('a door');
  });

  it('copies a prompt usable in any outside generator', () => {
    const text = copyPromptText('a door', SETTINGS);
    expect(text).toContain('Aspect ratio: 16:9');
    expect(text).toContain('Negative prompt');
  });
});

describe('source resolution and estimate', () => {
  const router = {
    estimate: () => ({
      available: true,
      offering: { provider: 'fal', model: 'fal-ai/flux/schnell' },
      estimate: { amount: 0.003, currency: 'USD', breakdown: [] },
    }),
  } as unknown as ProviderRouter;

  it('prefers free stock in auto mode, else AI', () => {
    expect(resolveSource({ ...SETTINGS, source: 'auto' }, { stock: true, ai: true })).toBe('stock');
    expect(resolveSource({ ...SETTINGS, source: 'auto' }, { stock: false, ai: true })).toBe('ai');
    expect(resolveSource({ ...SETTINGS, source: 'ai' }, { stock: true, ai: true })).toBe('ai');
  });

  it('counts pictures by source and prices only AI stills', () => {
    const plan = planVisuals([scene(0), scene(1), scene(2)], { ...SETTINGS, pacing: 'normal' });
    const estimate = estimateVisuals(router, plan, { ...SETTINGS, pacing: 'normal' }, { stock: true, ai: true });
    expect(estimate.pictureCount).toBe(2);
    expect(estimate.stockPictures).toBe(2);
    expect(estimate.aiPictures).toBe(0);
    expect(estimate.amount).toBe(0);

    const aiEstimate = estimateVisuals(
      router,
      plan,
      { ...SETTINGS, pacing: 'normal', source: 'ai' },
      { stock: true, ai: true },
    );
    expect(aiEstimate.aiPictures).toBe(2);
    expect(aiEstimate.amount).toBeCloseTo(0.006, 6);
    expect(aiEstimate.provider).toBe('fal');
  });

  it('reports no source at all instead of counting pictures it cannot make', () => {
    const plan = planVisuals([scene(0), scene(1)], { ...SETTINGS, pacing: 'normal' });
    const estimate = estimateVisuals(router, plan, { ...SETTINGS, pacing: 'normal' }, { stock: false, ai: false });
    expect(estimate.pictureCount).toBe(1);
    expect(estimate.stockPictures).toBe(0);
    expect(estimate.aiPictures).toBe(0);
    expect(estimate.amount).toBe(0);
    expect(estimate.note).toMatch(/No picture source/);
  });

  it('reports missing pictures instead of shipping a hole', () => {
    const plan = planVisuals([scene(0), scene(1)], SETTINGS);
    expect(() => assertComplete(plan, [])).toThrow(/without a picture/);
    expect(() =>
      assertComplete(plan, [
        {
          projectId: 'p',
          groupIndex: 0,
          sceneIdx: 0,
          path: 'a.png',
          source: 'stock',
          provider: 'pixabay',
          model: 'photo',
          license: 'Pixabay',
          sourceUrl: 'u',
          prompt: 'x',
          promptHash: 'h',
          width: 1,
          height: 1,
          camera: 'none',
          variant: 'wide',
          createdAt: 1,
        },
      ]),
    ).toThrow(/scene 2/);
  });
});
