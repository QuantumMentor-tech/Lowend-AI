// Settings are stored as JSON in the user-data folder. Validation lives here so
// main, the renderer and the tests share one definition.
import type { AppSettings, Language, RenderSettings, Theme, WhisperSettings } from '../../shared/types';
import { LANGUAGES, THEMES } from '../../shared/types';
import type { NarrationSettings, VoiceRef } from '../../shared/providers';
import type { LookSettings } from '../../shared/look';
import { DEFAULT_LOOK } from '../../shared/look';
import { normalizeLook } from '../look/schema';

export const SETTINGS_VERSION = 1;

export const DEFAULT_NARRATION: NarrationSettings = {
  mode: 'one',
  storyteller: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1 },
  fallback: { provider: 'edge', voice: 'en-US-GuyNeural', speed: 1 },
  characters: {},
  templateId: null,
};

export const DEFAULT_WHISPER: WhisperSettings = {
  binPath: '',
  modelPath: '',
  language: 'en',
};

export const DEFAULT_RENDER: RenderSettings = {
  aspect: '16:9',
  fps: 30,
  crossfadeSec: 0.6,
  burnCaptions: true,
  ffmpegPath: '',
};

export const DEFAULT_LOOK_SETTINGS: LookSettings = {
  ...DEFAULT_LOOK,
  grade: { ...DEFAULT_LOOK.grade },
  effects: { ...DEFAULT_LOOK.effects },
  captions: { ...DEFAULT_LOOK.captions },
  watermark: { ...DEFAULT_LOOK.watermark },
};

export function defaultSettings(outputDir: string): AppSettings {
  return {
    version: SETTINGS_VERSION,
    theme: 'dark',
    language: 'en',
    outputDir,
    lastPage: 'new-video',
    narration: { ...DEFAULT_NARRATION, characters: {} },
    whisper: { ...DEFAULT_WHISPER },
    render: { ...DEFAULT_RENDER },
    look: {
      ...DEFAULT_LOOK_SETTINGS,
      grade: { ...DEFAULT_LOOK.grade },
      effects: { ...DEFAULT_LOOK.effects },
      captions: { ...DEFAULT_LOOK.captions },
      watermark: { ...DEFAULT_LOOK.watermark },
    },
  };
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseVoiceRef(raw: unknown, fallback: VoiceRef | null): VoiceRef | null {
  if (!raw || typeof raw !== 'object') return fallback;
  const value = raw as Record<string, unknown>;
  const voice = str(value.voice).trim();
  if (!voice) return fallback;
  return {
    provider: str(value.provider, 'edge') || 'edge',
    voice,
    speed: num(value.speed, 1, 0.5, 2),
  };
}

export function normalizeNarration(raw: unknown): NarrationSettings {
  const base: NarrationSettings = { ...DEFAULT_NARRATION, characters: {} };
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Record<string, unknown>;
  const characters: NarrationSettings['characters'] = {};
  if (value.characters && typeof value.characters === 'object') {
    for (const [name, entry] of Object.entries(value.characters as Record<string, unknown>)) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const voice = str(record.voice).trim();
      if (!voice) continue;
      characters[name] = {
        provider: str(record.provider, 'edge') || 'edge',
        voice,
        speed: num(record.speed, 1, 0.5, 2),
      };
    }
  }
  return {
    mode: value.mode === 'per-character' ? 'per-character' : 'one',
    storyteller: parseVoiceRef(value.storyteller, base.storyteller) as VoiceRef,
    fallback: parseVoiceRef(value.fallback, base.fallback),
    characters,
    templateId: typeof value.templateId === 'string' ? value.templateId : null,
  };
}

export function normalizeWhisper(raw: unknown): WhisperSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WHISPER };
  const value = raw as Record<string, unknown>;
  return {
    binPath: str(value.binPath),
    modelPath: str(value.modelPath),
    language: str(value.language, 'en') || 'en',
  };
}

const PAGE_IDS = new Set([
  'new-video',
  'cast',
  'projects',
  'seasons',
  'voice',
  'setup',
  'settings',
  'how-to-use',
  'batch',
]);

const FPS_VALUES = [24, 25, 30, 60];

export function normalizeRender(raw: unknown): RenderSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_RENDER };
  const value = raw as Record<string, unknown>;
  const aspect = value.aspect === '9:16' ? '9:16' : '16:9';
  const fps = FPS_VALUES.includes(Number(value.fps)) ? Number(value.fps) : DEFAULT_RENDER.fps;
  return {
    aspect,
    fps,
    crossfadeSec: Math.round(num(value.crossfadeSec, DEFAULT_RENDER.crossfadeSec, 0, 2) * 10) / 10,
    burnCaptions: typeof value.burnCaptions === 'boolean' ? value.burnCaptions : DEFAULT_RENDER.burnCaptions,
    ffmpegPath: str(value.ffmpegPath).trim(),
  };
}

/** Coerce anything read from disk or IPC into a valid AppSettings. Never throws. */
export function normalizeSettings(input: unknown, outputDir: string): AppSettings {
  const base = defaultSettings(outputDir);
  if (!input || typeof input !== 'object') return base;
  const raw = input as Record<string, unknown>;
  const theme: Theme = THEMES.includes(raw.theme as Theme) ? (raw.theme as Theme) : base.theme;
  const language: Language = LANGUAGES.some((l) => l.id === raw.language) ? (raw.language as Language) : base.language;
  const dir = typeof raw.outputDir === 'string' && raw.outputDir.trim() ? raw.outputDir : base.outputDir;
  const lastPage = typeof raw.lastPage === 'string' && PAGE_IDS.has(raw.lastPage) ? raw.lastPage : base.lastPage;
  return {
    version: SETTINGS_VERSION,
    theme,
    language,
    outputDir: dir,
    lastPage,
    narration: normalizeNarration(raw.narration),
    whisper: normalizeWhisper(raw.whisper),
    render: normalizeRender(raw.render),
    look: normalizeLook(raw.look),
  };
}

/** Apply a partial patch with the same validation rules. Unknown keys are ignored. */
export function mergeSettings(current: AppSettings, patch: unknown): AppSettings {
  if (!patch || typeof patch !== 'object') return current;
  const p = patch as Record<string, unknown>;
  return normalizeSettings({ ...current, ...p, version: SETTINGS_VERSION }, current.outputDir);
}
