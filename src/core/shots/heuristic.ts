// The deterministic half of the Auto Director: read a scene's words and pick a
// shot. This runs with no key and no network, so the shot exists even when the
// LLM is unavailable, and it is the fallback for any scene the model skips.
// The rules are ordered by specificity; the first match wins.
import type { ShotAngle, ShotLens, ShotLight, ShotMotion, ShotSize, ShotValues } from '../../shared/shots';

interface Rule<T> {
  value: T;
  pattern: RegExp;
}

/** Subject scale: a landscape wants a wide, a feeling wants a face. */
const SIZE_RULES: Rule<ShotSize>[] = [
  {
    value: 'extreme-close-up',
    pattern:
      /\b(eyes?|lips|hand(s|s)? trembl\w*|tear(s)?|whisper(ed|s)? in (the )?ear|ring on (her|his|their) finger)\b/i,
  },
  {
    value: 'extreme-wide',
    pattern: /\b(vast|horizon|landscape|wilderness|desert|ocean|sea stretched|mountain range|skyline|panorama)\b/i,
  },
  {
    value: 'close-up',
    pattern:
      /\b(face|smile|smiled|tears?|cried|crying|afraid|terrified|fear|whispered|breathed|heart (pounded|raced|sank)|stared|looked into)\b/i,
  },
  {
    value: 'wide',
    pattern:
      /\b(harbou?r|village|forest|field(s)?|street(s)?|city|room was empty|hall|cavern|canyon|valley|lighthouse|station|shore)\b/i,
  },
  { value: 'medium', pattern: /\b(walked|ran|stood|sat|climbed|opened|reached|turned|carried|knelt)\b/i },
];

const ANGLE_RULES: Rule<ShotAngle>[] = [
  {
    value: 'low',
    pattern: /\b(tower(ed|ing)?|giant|king|queen|statue|mountain|loom(ed|ing)?|above (them|him|her)|throne)\b/i,
  },
  { value: 'high', pattern: /\b(alone|small|child|lost|knelt|kneel(ed|ing)?|afraid|cowering|below|trapped)\b/i },
  { value: 'dutch', pattern: /\b(panic|unsteady|dizzy|chaos|confus\w*|scream(ed|ing)?)\b/i },
  { value: 'overhead', pattern: /\b(map|table|bed|floor|from above|birds?-eye)\b/i },
];

const LENS_BY_SIZE: Record<ShotSize, ShotLens> = {
  'extreme-wide': '14mm',
  wide: '24mm',
  medium: '35mm',
  'close-up': '85mm',
  'extreme-close-up': '135mm',
};

const LIGHT_RULES: Rule<ShotLight>[] = [
  { value: 'low-key', pattern: /\b(night|midnight|dark(ness)?|shadow(s)?|dim|moonlit|blackout|flicker(ed|ing)?)\b/i },
  { value: 'golden-hour', pattern: /\b(sunrise|dawn|morning light|golden|first light)\b/i },
  { value: 'blue-hour', pattern: /\b(sunset|dusk|evening|twilight|blue hour)\b/i },
  { value: 'practical', pattern: /\b(lamp|candle|lantern|firelight|torch|streetlight|screen glow)\b/i },
  { value: 'hard', pattern: /\b(noon|midday|harsh|glare|sun beat)\b/i },
  { value: 'soft', pattern: /\b(fog|mist|overcast|rain|soft light|cloudy)\b/i },
  { value: 'high-key', pattern: /\b(bright|white room|hospital|clean|airy|snow)\b/i },
];

const MOTION_RULES: Rule<ShotMotion>[] = [
  { value: 'handheld', pattern: /\b(run(ning)?|chase(d|r)?|panic|struggl\w*|fight|crash(ed)?|sprint(ed|ing)?)\b/i },
  { value: 'crane-up', pattern: /\b(rise|rose|reveal(ed)?|spread out|opened before|tower(ed)?)\b/i },
  { value: 'pull-out', pattern: /\b(left behind|walked away|faded|disappeared|gone)\b/i },
  { value: 'pan-left', pattern: /\b(turned (away|back)|across the (room|field|water))\b/i },
  { value: 'pan-right', pattern: /\b(along the|following|tracked)\b/i },
  { value: 'push-in', pattern: /\b(realis(ed|ed)|understood|remembered|recognis(ed|ed)|leaned (in|closer))\b/i },
];

function firstMatch<T>(text: string, rules: Rule<T>[]): T | null {
  for (const rule of rules) if (rule.pattern.test(text)) return rule.value;
  return null;
}

export interface HeuristicInput {
  narration: string;
  dialogue?: { speaker: string; text: string }[];
  chapter?: string;
  imgPrompt?: string;
  /** Measured or estimated length; a very short scene rarely needs a wide. */
  durationSec?: number;
}

export interface HeuristicResult {
  values: ShotValues;
  /** One short line explaining the choice, shown next to the shot. */
  reason: string;
}

/**
 * Deterministic shot from scene text. Reads narration, dialogue and the image
 * prompt together, because "[IMG: @Mara at the @Harbor]" often carries the
 * subject the narration leaves implicit.
 */
export function heuristicShot(input: HeuristicInput): HeuristicResult {
  const text = [input.narration, ...(input.dialogue ?? []).map((line) => line.text), input.imgPrompt ?? '']
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!text) {
    return {
      values: { size: 'medium', angle: 'eye-level', lens: '50mm', light: 'natural', motion: 'static' },
      reason: 'No words to read yet, so the shot stays neutral.',
    };
  }

  const size = firstMatch(text, SIZE_RULES) ?? 'medium';
  const angle = firstMatch(text, ANGLE_RULES) ?? 'eye-level';
  const light = firstMatch(text, LIGHT_RULES) ?? 'natural';
  const motion =
    firstMatch(text, MOTION_RULES) ?? (size === 'wide' || size === 'extreme-wide' ? 'pan-right' : 'push-in');

  const lens = LENS_BY_SIZE[size];
  const reason = buildReason(size, angle, light, motion, input.durationSec);

  return { values: { size, angle, lens, light, motion }, reason };
}

const SIZE_WHY: Record<ShotSize, string> = {
  'extreme-wide': 'the scene is about a place, not a person',
  wide: 'the setting carries the scene',
  medium: 'a person is moving through the scene',
  'close-up': 'the scene turns on a feeling',
  'extreme-close-up': 'one small detail is the whole point',
};

function buildReason(
  size: ShotSize,
  angle: ShotAngle,
  light: ShotLight,
  motion: ShotMotion,
  durationSec?: number,
): string {
  const parts = [SIZE_WHY[size]];
  if (angle === 'low') parts.push('low angle for scale');
  if (angle === 'high') parts.push('high angle for vulnerability');
  if (angle === 'dutch') parts.push('dutch tilt for unease');
  if (light === 'low-key') parts.push('low-key light');
  if (motion === 'handheld') parts.push('handheld for urgency');
  if (typeof durationSec === 'number' && durationSec > 0 && durationSec < 2.5) parts.push('short beat');
  return parts.join(', ') + '.';
}

/** The neutral shot a project starts from before anything has been directed. */
export const NEUTRAL_SHOT: ShotValues = {
  size: 'medium',
  angle: 'eye-level',
  lens: '35mm',
  light: 'natural',
  motion: 'static',
};
