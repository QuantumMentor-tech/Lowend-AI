import type { AppSettings } from '../../shared/types';
import { isContrastReadable } from './contrast';

const RESOLUTIONS = new Set(['720p', '1080p', '1440p', '2160p']);
const ENCODERS = new Set(['auto', 'gpu', 'cpu']);
const FPS = new Set([24, 25, 30, 60]);

function inRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}

function validUrl(value: string): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || (url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(url.hostname));
  } catch {
    return false;
  }
}

function validPath(value: string): boolean {
  if (!value.trim()) return true;
  if (value.includes('\0')) return false;
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('\\\\');
}

/** Field-level validation for the Settings dialog and settings import. */
export function validateSettings(settings: AppSettings): string[] {
  const errors: string[] = [];
  if (!validPath(settings.outputDir)) errors.push('Output folder must be an absolute path.');
  if (!['16:9', '9:16', '1:1'].includes(settings.render.aspect)) errors.push('Video shape is invalid.');
  if (!RESOLUTIONS.has(settings.render.resolution)) errors.push('Final resolution is invalid.');
  if (!FPS.has(settings.render.fps)) errors.push('Frame rate is invalid.');
  if (!ENCODERS.has(settings.render.encoder)) errors.push('Encoder choice is invalid.');
  if (!inRange(settings.render.crossfadeSec, 0, 2)) errors.push('Crossfade must be 0–2 seconds.');
  if (!inRange(settings.render.motionStrength, 0, 100)) errors.push('Motion strength must be 0–100.');
  if (!inRange(settings.render.pauseBetweenScenesSec, 0, 5)) errors.push('Pause between scenes must be 0–5 seconds.');
  if (!inRange(settings.render.endSilenceSec, 0, 10)) errors.push('End silence must be 0–10 seconds.');
  if (!validPath(settings.render.titleFontPath)) errors.push('Title font must be an absolute file path.');
  if (!validPath(settings.render.ffmpegPath)) errors.push('FFmpeg path must be absolute.');
  if (!validUrl(settings.images.engineUrl)) errors.push('Image engine URL must be HTTPS or localhost HTTP.');
  if (!inRange(settings.images.width, 64, 8192) || !inRange(settings.images.height, 64, 8192)) {
    errors.push('Image width/height must be 64–8192.');
  }
  if (!validPath(settings.images.workflow)) errors.push('Image workflow must be an absolute file path.');
  if (!inRange(settings.images.timeoutSec, 10, 3600)) errors.push('Image timeout must be 10–3600 seconds.');
  if (!validPath(settings.videoScenes.workflow)) errors.push('Video workflow must be an absolute file path.');
  if (!inRange(settings.videoScenes.maxChainedClips, 1, 20)) errors.push('Max chained clips must be 1–20.');
  if (!inRange(settings.videoScenes.width, 64, 8192) || !inRange(settings.videoScenes.height, 64, 8192)) {
    errors.push('Video width/height must be 64–8192.');
  }
  if (!inRange(settings.videoScenes.frames, 0, 10000)) errors.push('Video frames must be 0–10000.');
  if (!inRange(settings.audio.musicVolume, 0, 100)) errors.push('Music volume must be 0–100.');
  for (const [label, value] of [
    ['Emotion', settings.audio.emotion],
    ['Pacing', settings.audio.pacing],
    ['Variation', settings.audio.variation],
  ] as const) {
    if (!inRange(value, 0, 100)) errors.push(`${label} must be 0–100.`);
  }
  if (!inRange(settings.audio.pauseBetweenSentencesSec, 0, 2)) errors.push('Sentence pause must be 0–2 seconds.');
  if (!settings.videoDefaults.voice.trim()) errors.push('Default voice cannot be empty.');
  if (!validPath(settings.whisper.binPath) || !validPath(settings.whisper.modelPath)) {
    errors.push('Whisper paths must be absolute.');
  }
  if (settings.appearance) {
    const check = isContrastReadable(
      settings.appearance.backgroundColor,
      settings.appearance.textColor,
    );
    if (!check.ok) errors.push(check.message);
  }
  return errors;
}
