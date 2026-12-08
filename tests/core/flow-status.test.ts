import { describe, expect, it } from 'vitest';
import {
  FLOW_STAGE_ORDER,
  firstOpenStage,
  getStageStatus,
  nextStage,
  previousStage,
  type FlowProjectState,
} from '../../src/core/flow/status';

const base: FlowProjectState = {
  script: '',
  scenes: 0,
  cast: 0,
  places: 0,
  voice: null,
  voiceEngineAvailable: true,
  picturesReady: 0,
  picturesTotal: 0,
};

const SCENE = '[IMG: a room]\nNarrator: Hello.';

const cases: Array<{ name: string; input: Partial<FlowProjectState>; stage: keyof ReturnType<typeof getStageStatus>; expected: string }> = [
  { name: 'empty script not started', input: {}, stage: 'script', expected: 'not_started' },
  { name: 'plain text parses as an implicit scene', input: { script: 'Just a line' }, stage: 'script', expected: 'done' },
  { name: 'one scene ready', input: { script: SCENE }, stage: 'script', expected: 'done' },
  { name: 'scene from project count', input: { scenes: 2 }, stage: 'script', expected: 'done' },
  { name: 'voice default done', input: {}, stage: 'voice', expected: 'done' },
  { name: 'voice configured done', input: { voice: { provider: 'kokoro', voice: 'heart' } }, stage: 'voice', expected: 'done' },
  { name: 'look default done', input: {}, stage: 'look', expected: 'done' },
  { name: 'look custom done', input: { lookConfigured: true }, stage: 'look', expected: 'done' },
  { name: 'cast skipped', input: {}, stage: 'cast', expected: 'done' },
  { name: 'cast present', input: { cast: 3 }, stage: 'cast', expected: 'done' },
  { name: 'places skipped', input: {}, stage: 'places', expected: 'done' },
  { name: 'places present', input: { places: 2 }, stage: 'places', expected: 'done' },
  { name: 'storyboard locked without scenes', input: {}, stage: 'storyboard', expected: 'locked' },
  { name: 'storyboard in progress with missing pictures', input: { scenes: 3, picturesReady: 1, picturesTotal: 3 }, stage: 'storyboard', expected: 'in_progress' },
  { name: 'storyboard done with pictures', input: { scenes: 3, picturesReady: 3, picturesTotal: 3 }, stage: 'storyboard', expected: 'done' },
  { name: 'storyboard in progress no picture info', input: { scenes: 2 }, stage: 'storyboard', expected: 'in_progress' },
  { name: 'music locked without scenes', input: {}, stage: 'music', expected: 'locked' },
  { name: 'music in progress without plan', input: { scenes: 1 }, stage: 'music', expected: 'in_progress' },
  { name: 'music done with plan', input: { scenes: 1, musicConfigured: true }, stage: 'music', expected: 'done' },
  { name: 'build locked without scenes', input: {}, stage: 'build', expected: 'locked' },
  { name: 'build locked without voice engine', input: { scenes: 1, voiceEngineAvailable: false }, stage: 'build', expected: 'locked' },
  { name: 'build needs attention for missing pictures', input: { scenes: 2, picturesTotal: 2, picturesReady: 0 }, stage: 'build', expected: 'needs_attention' },
  { name: 'build ready with all pictures', input: { scenes: 2, picturesTotal: 2, picturesReady: 2 }, stage: 'build', expected: 'ready' },
  { name: 'build needs attention with no picture metadata', input: { scenes: 1 }, stage: 'build', expected: 'needs_attention' },
  { name: 'build not blocked by optional cast/places', input: { scenes: 1, cast: 0, places: 0 }, stage: 'build', expected: 'needs_attention' },
];

describe('getStageStatus', () => {
  it.each(cases)('$name', ({ input, stage, expected }) => {
    const statuses = getStageStatus({ ...base, ...input });
    expect(statuses[stage].status).toBe(expected);
  });

  it('returns all eight stages in order', () => {
    expect(Object.keys(getStageStatus(base))).toEqual(FLOW_STAGE_ORDER);
  });

  it('explains a locked stage with jumpable requirements', () => {
    const statuses = getStageStatus({ ...base, scenes: 1, voiceEngineAvailable: false });
    expect(statuses.build.requirements).toEqual([
      expect.objectContaining({ stage: 'voice' }),
    ]);
  });

  it('summarises scenes, voice and pictures', () => {
    const statuses = getStageStatus({
      ...base,
      script: SCENE,
      scenes: 3,
      voice: { provider: 'kokoro', voice: 'heart' },
      picturesReady: 2,
      picturesTotal: 3,
    });
    expect(statuses.script.summary).toContain('scene');
    expect(statuses.voice.summary).toContain('kokoro');
    expect(statuses.storyboard.summary).toContain('2 of 3');
  });

  it('navigates stages in both directions', () => {
    expect(nextStage('script')).toBe('voice');
    expect(previousStage('build')).toBe('music');
    expect(previousStage('script')).toBeNull();
    expect(firstOpenStage(getStageStatus({ ...base, script: SCENE }))).toBe('script');
  });
});
