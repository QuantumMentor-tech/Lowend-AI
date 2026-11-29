import { describe, expect, it, vi } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { SceneShotStore, isLockedSource } from '../../src/core/shots/store';
import { NEUTRAL_SHOT, heuristicShot } from '../../src/core/shots/heuristic';
import {
  SHOT_PRESETS,
  coerceShotValues,
  describeShot,
  isShotPresetId,
  motionToCamera,
  shotLanguageFor,
  shotPreset,
  shotPromptLanguage,
} from '../../src/core/shots/presets';
import { DIRECTOR_BATCH_SIZE, buildDirectorMessages, directorRequest } from '../../src/core/shots/prompt';
import { directHeuristically, mergeShots, parseDirectorAnswer, runDirector } from '../../src/core/shots/director';
import { ProviderError } from '../../src/core/providers/errors';
import type { ProviderRouter } from '../../src/core/providers/router';
import type { DirectorSceneInput, ShotValues } from '../../src/shared/shots';

const BASE: ShotValues = { size: 'medium', angle: 'eye-level', lens: '35mm', light: 'natural', motion: 'static' };

function scene(overrides: Partial<DirectorSceneInput> = {}): DirectorSceneInput {
  return { idx: 0, chapter: '', narration: '', dialogue: [], imgPrompt: '', ...overrides };
}

function store(): SceneShotStore {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return new SceneShotStore(db);
}

function routerReturning(text: string): ProviderRouter {
  return {
    run: vi.fn(async () => ({
      asset: { text },
      offeringId: 'o1',
      provider: 'openrouter',
      model: 'm1',
      attempts: 1,
      durationMs: 12,
      cost: { estimated: 0.001, actual: 0.001, currency: 'USD' },
    })),
  } as unknown as ProviderRouter;
}

describe('heuristic shot', () => {
  it('stays neutral when there are no words to read', () => {
    const result = heuristicShot({ narration: '' });
    expect(result.values).toEqual({ ...BASE, lens: '50mm' });
    expect(result.reason).toMatch(/No words/);
  });

  it('picks the subject scale from the strongest matching rule', () => {
    expect(heuristicShot({ narration: 'her eyes filled' }).values.size).toBe('extreme-close-up');
    expect(heuristicShot({ narration: 'a vast desert' }).values.size).toBe('extreme-wide');
    expect(heuristicShot({ narration: 'she smiled at him' }).values.size).toBe('close-up');
    expect(heuristicShot({ narration: 'the harbor at dawn' }).values.size).toBe('wide');
    expect(heuristicShot({ narration: 'he walked home' }).values.size).toBe('medium');
  });

  it('matches the lens to the shot size', () => {
    expect(heuristicShot({ narration: 'a vast desert' }).values.lens).toBe('14mm');
    expect(heuristicShot({ narration: 'the harbor at dawn' }).values.lens).toBe('24mm');
    expect(heuristicShot({ narration: 'he walked home' }).values.lens).toBe('35mm');
    expect(heuristicShot({ narration: 'she smiled at him' }).values.lens).toBe('85mm');
    expect(heuristicShot({ narration: 'her eyes filled' }).values.lens).toBe('135mm');
  });

  it('reads the angle, light and motion from the text', () => {
    expect(heuristicShot({ narration: 'the king towered over them' }).values.angle).toBe('low');
    expect(heuristicShot({ narration: 'she stood alone' }).values.angle).toBe('high');
    expect(heuristicShot({ narration: 'panic in the crowd' }).values.angle).toBe('dutch');
    expect(heuristicShot({ narration: 'a map on the table' }).values.angle).toBe('overhead');

    expect(heuristicShot({ narration: 'night fell' }).values.light).toBe('low-key');
    expect(heuristicShot({ narration: 'sunrise over the hill' }).values.light).toBe('golden-hour');
    expect(heuristicShot({ narration: 'at sunset' }).values.light).toBe('blue-hour');
    expect(heuristicShot({ narration: 'a lantern in the dark' }).values.light).toBe('low-key');
    expect(heuristicShot({ narration: 'noon heat' }).values.light).toBe('hard');
    expect(heuristicShot({ narration: 'fog rolled in' }).values.light).toBe('soft');
    expect(heuristicShot({ narration: 'a bright white room' }).values.light).toBe('high-key');

    expect(heuristicShot({ narration: 'he was running' }).values.motion).toBe('handheld');
    expect(heuristicShot({ narration: 'the sun rose' }).values.motion).toBe('crane-up');
    expect(heuristicShot({ narration: 'she walked away' }).values.motion).toBe('pull-out');
    expect(heuristicShot({ narration: 'he turned away' }).values.motion).toBe('pan-left');
    expect(heuristicShot({ narration: 'along the river' }).values.motion).toBe('pan-right');
    expect(heuristicShot({ narration: 'she realised the truth' }).values.motion).toBe('push-in');
  });

  it('falls back to a pan for wide shots and a push for everything else', () => {
    expect(heuristicShot({ narration: 'the village' }).values.motion).toBe('pan-right');
    expect(heuristicShot({ narration: 'the village' }).values.size).toBe('wide');
    expect(heuristicShot({ narration: 'a chair' }).values.motion).toBe('push-in');
  });

  it('reads dialogue and the picture prompt too', () => {
    const result = heuristicShot({
      narration: '',
      dialogue: [{ speaker: 'Mara', text: 'I am afraid.' }],
      imgPrompt: '[IMG: a vast landscape]',
    });
    // "afraid" is a close-up word, "vast" an extreme-wide one; the earlier rule wins.
    expect(result.values.size).toBe('extreme-wide');
  });

  it('adds a short-beat note for a very short scene', () => {
    expect(heuristicShot({ narration: 'she smiled', durationSec: 1.2 }).reason).toContain('short beat');
    expect(heuristicShot({ narration: 'she smiled', durationSec: 9 }).reason).not.toContain('short beat');
  });

  it('exposes a neutral starting shot with a 35mm lens', () => {
    expect(NEUTRAL_SHOT).toEqual(BASE);
  });
});

describe('shot presets', () => {
  it('looks presets up by id and rejects unknown ids', () => {
    expect(shotPreset('epic-wide')?.values.size).toBe('extreme-wide');
    expect(shotPreset('nope')).toBeNull();
    expect(isShotPresetId('drama-close-up')).toBe(true);
    expect(isShotPresetId('nope')).toBe(false);
    expect(SHOT_PRESETS).toHaveLength(3);
  });

  it('describes a shot for the UI', () => {
    expect(describeShot(SHOT_PRESETS[0].values)).toBe('extreme-wide · low angle · 14mm · golden-hour · crane-up');
  });

  it('uses the preset wording for an exact match and builds it otherwise', () => {
    expect(shotLanguageFor(SHOT_PRESETS[0].values)).toBe(SHOT_PRESETS[0].promptLanguage);
    expect(shotLanguageFor({ ...SHOT_PRESETS[0].values, motion: 'static' })).toBe(
      shotPromptLanguage(SHOT_PRESETS[0].values),
    );
    expect(shotPromptLanguage({ size: 'wide', angle: 'high', lens: '24mm', light: 'soft' })).toBe(
      'wide shot, high angle, 24mm lens, soft light',
    );
  });

  it('coerces a partial answer onto a base without inventing values', () => {
    expect(coerceShotValues({ size: 'wide', angle: 'nonsense' } as unknown as Partial<ShotValues>, BASE)).toEqual({
      ...BASE,
      size: 'wide',
    });
    expect(coerceShotValues(null, BASE)).toEqual(BASE);
    expect(coerceShotValues({}, BASE)).toEqual(BASE);
  });

  it('maps shot motion onto renderer camera moves', () => {
    expect(motionToCamera('push-in')).toBe('zoom-in');
    expect(motionToCamera('pull-out')).toBe('zoom-out');
    expect(motionToCamera('pan-left')).toBe('pan-left');
    expect(motionToCamera('pan-right')).toBe('pan-right');
    expect(motionToCamera('crane-up')).toBe('drift-up');
    expect(motionToCamera('handheld')).toBe('drift-down');
    expect(motionToCamera('static')).toBe('none');
  });
});

describe('director prompt', () => {
  it('lists every allowed value and one block per scene', () => {
    const messages = buildDirectorMessages({
      scenes: [
        scene({ idx: 1, chapter: 'One', narration: 'Night fell.', durationSec: 4.25 }),
        scene({
          idx: 2,
          dialogue: [{ speaker: 'Mara', text: 'Run.' }],
          imgPrompt: 'a harbor',
        }),
      ],
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toContain('extreme-wide, wide, medium, close-up, extreme-close-up');
    expect(messages[0].content).toContain('"shots"');
    const user = messages[1].content;
    expect(user).toContain('scene 1:');
    expect(user).toContain('chapter: One');
    expect(user).toContain('duration: 4.3s');
    expect(user).toContain('dialogue: Mara: Run.');
    expect(user).toContain('picture: a harbor');
    expect(user).toContain('Direction: natural, cinematic, story-led.');
  });

  it('uses the caller style when one is given', () => {
    const messages = buildDirectorMessages({ scenes: [scene()], style: 'tense folk horror' });
    expect(messages[1].content).toContain('Direction for the whole video: tense folk horror');
  });

  it('prices the call from the scene count, with a hard ceiling', () => {
    const small = directorRequest({ scenes: [scene()] });
    expect(small.json).toBe(true);
    expect(small.temperature).toBe(0.5);
    expect(small.maxOutputTokens).toBe(120 + 90);
    const big = directorRequest({ scenes: Array.from({ length: 200 }, (_, idx) => scene({ idx })) });
    expect(big.maxOutputTokens).toBe(4000);
    expect(DIRECTOR_BATCH_SIZE).toBe(12);
  });
});

describe('parseDirectorAnswer', () => {
  const fallback = (idx: number): ShotValues => ({ ...BASE, motion: idx % 2 === 0 ? 'static' : 'push-in' });

  it('reads a shots object and keeps recognised values', () => {
    const parsed = parseDirectorAnswer(
      {
        shots: [
          { scene: 0, size: 'wide', angle: 'low', lens: '24mm', light: 'soft', motion: 'crane-up', reason: 'scale' },
        ],
      },
      fallback,
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0].values).toEqual({
      size: 'wide',
      angle: 'low',
      lens: '24mm',
      light: 'soft',
      motion: 'crane-up',
    });
    expect(parsed[0].reason).toBe('scale');
  });

  it('accepts a bare array and alternate index keys', () => {
    const parsed = parseDirectorAnswer(
      [
        { sceneIdx: 1, size: 'close-up' },
        { idx: '2', size: 'wide' },
      ],
      fallback,
    );
    expect(parsed.map((entry) => entry.scene)).toEqual([1, 2]);
    expect(parsed[0].values.size).toBe('close-up');
    expect(parsed[1].values.size).toBe('wide');
  });

  it('fills unknown values from the fallback and skips unusable entries', () => {
    const parsed = parseDirectorAnswer(
      { shots: [{ scene: 1, size: 'nonsense' }, { scene: -1 }, { scene: 'x' }, null, { scene: 3 }] },
      fallback,
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].values).toEqual(fallback(1));
    expect(parsed[0].values.motion).toBe('push-in');
    expect(parsed[1].values).toEqual(fallback(3));
  });

  it('derives a readable reason when the model gives none', () => {
    const parsed = parseDirectorAnswer({ shots: [{ scene: 0, size: 'wide' }] }, fallback);
    expect(parsed[0].reason).toBe(describeShot(parsed[0].values));
    expect(parseDirectorAnswer(null, fallback)).toEqual([]);
    expect(parseDirectorAnswer('nope', fallback)).toEqual([]);
  });
});

describe('merging shots', () => {
  it('never overwrites a hand-set or preset shot', () => {
    const shots = store();
    shots.put('p1', 0, BASE, 'manual', 'mine', 1);
    shots.put('p1', 1, BASE, 'preset', 'epic', 1);

    const result = mergeShots(
      { store: shots, now: () => 10 },
      {
        projectId: 'p1',
        scenes: [scene({ idx: 0 }), scene({ idx: 1 }), scene({ idx: 2, narration: 'she smiled' })],
        fromModel: [],
        source: 'auto',
      },
    );

    expect(result.skipped).toEqual([0, 1]);
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0].sceneIdx).toBe(2);
    expect(shots.get('p1', 0)?.source).toBe('manual');
    expect(shots.get('p1', 1)?.source).toBe('preset');
  });

  it('uses the model answer when present and the heuristic otherwise', () => {
    const shots = store();
    const modelShot = { scene: 0, values: { ...BASE, size: 'extreme-wide' as const }, reason: 'from model' };
    const result = mergeShots(
      { store: shots, now: () => 5 },
      {
        projectId: 'p1',
        scenes: [scene({ idx: 0 }), scene({ idx: 1, narration: 'she smiled' })],
        fromModel: [modelShot],
        source: 'model',
      },
    );
    expect(result.shots[0].size).toBe('extreme-wide');
    expect(result.shots[0].reason).toBe('from model');
    expect(result.shots[1].size).toBe('close-up');
    expect(result.shots.every((shot) => shot.source === 'model')).toBe(true);
    expect(result.shots[0].updatedAt).toBe(5);
  });

  it('runs the deterministic pass with no model and no cost', () => {
    const shots = store();
    const result = directHeuristically(
      { store: shots },
      { projectId: 'p1', scenes: [scene({ idx: 0, narration: 'the harbor at dawn' })] },
    );
    expect(result.shots[0].size).toBe('wide');
    expect(result.shots[0].source).toBe('auto');
  });
});

describe('runDirector', () => {
  it('refuses to run with no scenes', async () => {
    const result = await runDirector(
      { router: routerReturning('{}'), store: store() },
      { projectId: 'p1', scenes: [] },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('bad_request');
  });

  it('propagates a cancel and degrades everything else to the built-in rules', async () => {
    const cancelRouter = {
      run: vi.fn(async () => {
        throw new ProviderError({ code: 'canceled', provider: 'openrouter', message: 'stop' });
      }),
    } as unknown as ProviderRouter;
    const canceled = await runDirector(
      { router: cancelRouter, store: store() },
      { projectId: 'p1', scenes: [scene()] },
    );
    expect(canceled.ok).toBe(false);
    if (!canceled.ok) expect(canceled.error.code).toBe('canceled');

    const brokenRouter = {
      run: vi.fn(async () => {
        throw new Error('network down');
      }),
    } as unknown as ProviderRouter;
    const logged: string[] = [];
    const fallback = await runDirector(
      { router: brokenRouter, store: store(), log: (message) => logged.push(message) },
      { projectId: 'p1', scenes: [scene({ narration: 'she smiled' })] },
    );
    expect(fallback.ok).toBe(true);
    if (fallback.ok) {
      expect(fallback.value.call.provider).toBe('built-in');
      expect(fallback.value.call.cost.actual).toBe(0);
      expect(fallback.value.shots[0].size).toBe('close-up');
    }
    expect(logged.join(' ')).toContain('fell back');
  });

  it('merges a usable model answer', async () => {
    const text =
      '```json\n{"shots":[{"scene":0,"size":"wide","angle":"high","lens":"24mm","light":"soft","motion":"pan-right","reason":"space"}]}\n```';
    const shots = store();
    const result = await runDirector(
      { router: routerReturning(text), store: shots },
      { projectId: 'p1', scenes: [scene()] },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.call.provider).toBe('openrouter');
      expect(result.value.shots[0].size).toBe('wide');
      expect(result.value.shots[0].source).toBe('model');
    }
  });

  it('falls back to the rules when the answer is unusable', async () => {
    const logged: string[] = [];
    const result = await runDirector(
      { router: routerReturning('I cannot help with that.'), store: store(), log: (m) => logged.push(m) },
      { projectId: 'p1', scenes: [scene({ narration: 'the harbor at dawn' })] },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.shots[0].source).toBe('auto');
      expect(result.value.shots[0].size).toBe('wide');
    }
    expect(logged.join(' ')).toContain('no usable shots');
  });
});

describe('shot store', () => {
  it('round-trips one shot per scene and replaces in place', () => {
    const shots = store();
    shots.put('p1', 0, BASE, 'auto', 'first', 1);
    shots.put('p1', 0, { ...BASE, size: 'wide' }, 'manual', 'second', 2);
    shots.put('p1', 1, BASE, 'auto', 'other', 1);

    expect(shots.list('p1')).toHaveLength(2);
    expect(shots.get('p1', 0)?.size).toBe('wide');
    expect(shots.get('p1', 0)?.reason).toBe('second');
    expect(shots.get('p1', 0)?.updatedAt).toBe(2);
    expect([...shots.map('p1').keys()]).toEqual([0, 1]);
    expect(shots.get('p2', 0)).toBeNull();
  });

  it('removes one scene or the whole project', () => {
    const shots = store();
    shots.put('p1', 0, BASE, 'auto', 'a', 1);
    shots.put('p1', 1, BASE, 'auto', 'b', 1);
    shots.remove('p1', 0);
    expect(shots.list('p1').map((shot) => shot.sceneIdx)).toEqual([1]);
    shots.remove('p1');
    expect(shots.list('p1')).toEqual([]);
  });

  it('coerces an unknown stored value instead of returning garbage', () => {
    const shots = store();
    shots.put('p1', 0, BASE, 'auto', 'a', 1);
    const db = (shots as unknown as { db: { prepare(sql: string): { run(...args: unknown[]): void } } }).db;
    db.prepare("UPDATE scene_shots SET size = 'huge', source = 'weird' WHERE project_id = 'p1'").run();
    const shot = shots.get('p1', 0);
    expect(shot?.size).toBe('medium');
    expect(shot?.source).toBe('auto');
  });

  it('treats manual and preset as locks', () => {
    expect(isLockedSource('manual')).toBe(true);
    expect(isLockedSource('preset')).toBe(true);
    expect(isLockedSource('auto')).toBe(false);
    expect(isLockedSource('model')).toBe(false);
  });
});
