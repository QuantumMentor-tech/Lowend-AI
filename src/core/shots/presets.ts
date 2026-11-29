// Shot Builder presets and the language each one adds to a picture prompt.
// Values are deliberately conservative: every preset is a valid combination a
// still generator can render, and the prompt text never contradicts the camera.
import type { ShotPresetId, ShotPresetInfo, ShotValues, SceneShot, ShotMotion } from '../../shared/shots';
import type { CameraMove } from '../../shared/visuals';

export const SHOT_PRESETS: readonly ShotPresetInfo[] = [
  {
    id: 'epic-wide',
    labelKey: 'shots.preset.epicWide.label',
    ledeKey: 'shots.preset.epicWide.lede',
    values: { size: 'extreme-wide', angle: 'low', lens: '14mm', light: 'golden-hour', motion: 'crane-up' },
    promptLanguage: 'epic extreme wide shot, low angle, 14mm lens, sweeping golden-hour light, vast scale',
  },
  {
    id: 'drama-close-up',
    labelKey: 'shots.preset.dramaCloseUp.label',
    ledeKey: 'shots.preset.dramaCloseUp.lede',
    values: { size: 'close-up', angle: 'eye-level', lens: '85mm', light: 'low-key', motion: 'push-in' },
    promptLanguage: 'dramatic close-up, 85mm portrait lens, shallow depth of field, low-key light, intimate',
  },
  {
    id: 'documentary-35mm',
    labelKey: 'shots.preset.documentary35mm.label',
    ledeKey: 'shots.preset.documentary35mm.lede',
    values: { size: 'medium', angle: 'eye-level', lens: '35mm', light: 'natural', motion: 'handheld' },
    promptLanguage: 'documentary medium shot, 35mm lens, natural available light, observational, unstaged',
  },
];

const BY_ID = new Map<ShotPresetId, ShotPresetInfo>(SHOT_PRESETS.map((preset) => [preset.id, preset]));

export function shotPreset(id: string): ShotPresetInfo | null {
  return BY_ID.get(id as ShotPresetId) ?? null;
}

export function isShotPresetId(value: unknown): value is ShotPresetId {
  return typeof value === 'string' && BY_ID.has(value as ShotPresetId);
}

/** Human-readable one-liner for the UI ("Wide · low angle · 24mm · natural · crane up"). */
export function describeShot(shot: Pick<SceneShot, 'size' | 'angle' | 'lens' | 'light' | 'motion'>): string {
  return [shot.size, shot.angle + ' angle', shot.lens, shot.light, shot.motion].join(' · ');
}

/**
 * The shot language appended to an image prompt. Kept short and lowercase so it
 * reads as prompt syntax rather than a sentence, and it never re-describes the
 * subject: the scene prompt still owns what is in frame.
 */
export function shotPromptLanguage(shot: Pick<SceneShot, 'size' | 'angle' | 'lens' | 'light'>): string {
  return [shot.size + ' shot', shot.angle + ' angle', shot.lens + ' lens', shot.light + ' light'].join(', ');
}

/**
 * The shot language appended to an image prompt. A shot that matches a preset
 * verbatim uses the preset's own wording (it was written for that combination);
 * anything else is described from its values.
 */
export function shotLanguageFor(shot: Pick<SceneShot, 'size' | 'angle' | 'lens' | 'light' | 'motion'>): string {
  const preset = SHOT_PRESETS.find(
    (entry) =>
      entry.values.size === shot.size &&
      entry.values.angle === shot.angle &&
      entry.values.lens === shot.lens &&
      entry.values.light === shot.light &&
      entry.values.motion === shot.motion,
  );
  return preset ? preset.promptLanguage : shotPromptLanguage(shot);
}

/** Merge partial values over a base, used when a model returns an incomplete answer. */
export function coerceShotValues(raw: Partial<ShotValues> | null | undefined, base: ShotValues): ShotValues {
  const pick = <K extends keyof ShotValues>(key: K, allowed: readonly ShotValues[K][]): ShotValues[K] => {
    const value = raw?.[key];
    return allowed.includes(value as ShotValues[K]) ? (value as ShotValues[K]) : base[key];
  };
  return {
    size: pick('size', ['extreme-wide', 'wide', 'medium', 'close-up', 'extreme-close-up']),
    angle: pick('angle', ['eye-level', 'low', 'high', 'dutch', 'overhead']),
    lens: pick('lens', ['14mm', '24mm', '35mm', '50mm', '85mm', '135mm']),
    light: pick('light', ['natural', 'golden-hour', 'blue-hour', 'hard', 'soft', 'low-key', 'high-key', 'practical']),
    motion: pick('motion', ['static', 'push-in', 'pull-out', 'pan-left', 'pan-right', 'crane-up', 'handheld']),
  };
}

/**
 * Shot motion in the renderer's vocabulary. The shot uses film language
 * ("crane-up"), the timeline uses zoompan moves, so one maps to the other here
 * instead of in the compiler.
 */
export function motionToCamera(motion: ShotMotion): CameraMove {
  switch (motion) {
    case 'push-in':
      return 'zoom-in';
    case 'pull-out':
      return 'zoom-out';
    case 'pan-left':
      return 'pan-left';
    case 'pan-right':
      return 'pan-right';
    case 'crane-up':
      return 'drift-up';
    case 'handheld':
      // A slow drift reads as a hand-held float without shaking the still.
      return 'drift-down';
    default:
      return 'none';
  }
}
