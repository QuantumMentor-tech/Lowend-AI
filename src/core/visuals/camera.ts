// Scene mood → camera move → FFmpeg filter. Stills get motion from zoompan so a
// still never looks static next to stock footage.
import type { CameraMove, PictureVariant } from '../../shared/visuals';

const MOOD_RULES: { match: RegExp; move: CameraMove }[] = [
  { match: /\b(calm|sleep|bedtime|gentle|slow|soft|quiet|peaceful)\b/i, move: 'zoom-in' },
  { match: /\b(tense|suspense|horror|scary|dark|mystery|dread)\b/i, move: 'pan-right' },
  { match: /\b(sad|melancholy|lonely|grief)\b/i, move: 'zoom-out' },
  { match: /\b(epic|grand|adventure|sweeping)\b/i, move: 'drift-up' },
  { match: /\b(playful|fun|energetic|fast|upbeat)\b/i, move: 'drift-down' },
  { match: /\b(warm|hopeful|cozy)\b/i, move: 'zoom-in' },
];

/** Pick a move from the mood text, with the variant as a fallback signal. */
export function cameraForScene(mood: string | undefined, variant: PictureVariant): CameraMove {
  const text = (mood ?? '').trim();
  if (text) {
    for (const rule of MOOD_RULES) {
      if (rule.match.test(text)) return rule.move;
    }
  }
  if (variant === 'close') return 'zoom-in';
  if (variant === 'pan') return 'pan-left';
  return 'zoom-in';
}

export interface CameraOptions {
  width: number;
  height: number;
  fps?: number;
  durationSec?: number;
}

/** Human label for the UI. */
export function cameraLabel(move: CameraMove): string {
  switch (move) {
    case 'zoom-in':
      return 'Slow zoom in';
    case 'zoom-out':
      return 'Slow zoom out';
    case 'pan-left':
      return 'Pan left';
    case 'pan-right':
      return 'Pan right';
    case 'drift-up':
      return 'Drift up';
    case 'drift-down':
      return 'Drift down';
    default:
      return 'Static';
  }
}

/**
 * FFmpeg filter parameters for one still. The output is a complete filter chain
 * that turns a single image into a moving clip of the requested size.
 */
export function cameraFilter(move: CameraMove, options: CameraOptions): string {
  const { width, height } = options;
  const fps = options.fps ?? 30;
  const lastFrame = Math.max(1, Math.round((options.durationSec ?? 8) * fps) - 1);
  const progress = `min(on/${lastFrame},1)`;
  const size = width + 'x' + height;
  const center = "x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'";

  switch (move) {
    case 'zoom-in':
      return `zoompan=z='1+0.25*${progress}':` + center + ':d=1:s=' + size + ':fps=' + fps;
    case 'zoom-out':
      return `zoompan=z='1.25-0.25*${progress}':` + center + ':d=1:s=' + size + ':fps=' + fps;
    case 'pan-right':
      return `zoompan=z='1.15':x='(iw-iw/zoom)*${progress}':y='ih/2-(ih/zoom/2)':d=1:s=` + size + ':fps=' + fps;
    case 'pan-left':
      return `zoompan=z='1.15':x='(iw-iw/zoom)*(1-${progress})':y='ih/2-(ih/zoom/2)':d=1:s=` + size + ':fps=' + fps;
    case 'drift-up':
      return `zoompan=z='1.12':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*(1-${progress})':d=1:s=` + size + ':fps=' + fps;
    case 'drift-down':
      return `zoompan=z='1.12':x='iw/2-(iw/zoom/2)':y='(ih-ih/zoom)*${progress}':d=1:s=` + size + ':fps=' + fps;
    default:
      return 'scale=' + width + ':' + height + ':force_original_aspect_ratio=increase,crop=' + width + ':' + height;
  }
}
