// Settings are stored as JSON in the user-data folder. Validation lives here so
// main, the renderer and the tests share one definition.
import type {
  AppearanceSettings,
  AppSettings,
  AudioGenerationSettings,
  BackupSettings,
  CostGuardSettings,
  ImageGenerationSettings,
  Language,
  NewVideoDefaults,
  RenderSettings,
  StorageSettings,
  Theme,
  ToggleStyle,
  VideoSceneSettings,
  WhisperSettings,
} from '../../shared/types';
import { LANGUAGES, THEMES } from '../../shared/types';
import { CONFIG_SCHEMA_VERSION } from '../../shared/paths';
import type { NarrationSettings, VoiceRef } from '../../shared/providers';
import { ROUTED_TASKS } from '../../shared/providers';
import type { LookSettings } from '../../shared/look';
import { DEFAULT_LOOK } from '../../shared/look';
import { normalizeLook } from '../look/schema';

/** Bumped whenever a stored config needs rewriting. See migrateConfig. */
export const SETTINGS_VERSION = CONFIG_SCHEMA_VERSION;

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
  resolution: '1080p',
  fps: 30,
  encoder: 'auto',
  crossfadeSec: 0.6,
  motionStrength: 35,
  pauseBetweenScenesSec: 0,
  endSilenceSec: 0.5,
  chapterTitles: true,
  titleFontPath: '',
  burnCaptions: true,
  ffmpegPath: '',
};

export const DEFAULT_IMAGES: ImageGenerationSettings = {
  engineUrl: 'http://127.0.0.1:8188',
  workflow: '',
  width: 1024,
  height: 576,
  timeoutSec: 300,
};

export const DEFAULT_VIDEO_SCENES: VideoSceneSettings = {
  workflow: '',
  maxChainedClips: 3,
  shortClipBehavior: 'loop',
  width: 768,
  height: 432,
  frames: 0,
  negativePrompt: 'text, watermark, logo, low quality, deformed',
};

export const DEFAULT_AUDIO: AudioGenerationSettings = {
  musicVolume: 35,
  voiceDevice: 'cpu',
  emotion: 50,
  pacing: 50,
  variation: 40,
  pauseBetweenSentencesSec: 0.2,
};

export const DEFAULT_VIDEO_DEFAULTS: NewVideoDefaults = {
  voice: 'en-US-AriaNeural',
  voiceEffect: 'clean',
  studioClean: true,
};

export const DEFAULT_BACKUP: BackupSettings = {
  notifyWhenDone: true,
  soundWhenDone: false,
  crashReports: false,
};

export const DEFAULT_COST_GUARD: CostGuardSettings = {
  autoPauseOverEstimate: false,
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  backgroundColor: '#0f172a',
  textColor: '#f8fafc',
  accentColor: '#3b82f6',
  toggleStyle: 'pill',
};

export const DEFAULT_VOICE_CLONING_CONSENT = {
  firstRunAccepted: false,
  acceptedAt: null as number | null,
};

export const DEFAULT_LOOK_SETTINGS: LookSettings = {
  ...DEFAULT_LOOK,
  grade: { ...DEFAULT_LOOK.grade },
  effects: { ...DEFAULT_LOOK.effects },
  captions: { ...DEFAULT_LOOK.captions },
  watermark: { ...DEFAULT_LOOK.watermark },
};

/** 2 GB default cache cap; large enough for a long build, small enough to notice. */
export const DEFAULT_CACHE_CAP_BYTES = 2 * 1024 * 1024 * 1024;

export const DEFAULT_STORAGE: StorageSettings = {
  cacheCapBytes: DEFAULT_CACHE_CAP_BYTES,
};

export function defaultSettings(outputDir: string): AppSettings {
  return {
    version: 1,
    schemaVersion: SETTINGS_VERSION,
    theme: 'dark',
    language: 'en',
    outputDir,
    lastPage: 'new-video',
    installMode: 'cloud',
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
    storage: { ...DEFAULT_STORAGE },
    images: { ...DEFAULT_IMAGES },
    videoScenes: { ...DEFAULT_VIDEO_SCENES },
    audio: { ...DEFAULT_AUDIO },
    videoDefaults: { ...DEFAULT_VIDEO_DEFAULTS },
    backup: { ...DEFAULT_BACKUP },
    costGuard: { ...DEFAULT_COST_GUARD },
    appearance: { ...DEFAULT_APPEARANCE },
  };
}

const PAGE_IDS = new Set([
  'new-video',
  'cast',
  'projects',
  'seasons',
  'voice',
  'models',
  'setup',
  'settings',
  'how-to-use',
  'batch',
]);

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

const FPS_VALUES = [24, 25, 30, 60];

const MIN_CACHE_CAP = 64 * 1024 * 1024;
const MAX_CACHE_CAP = 500 * 1024 * 1024 * 1024;

export function normalizeStorage(raw: unknown): StorageSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STORAGE };
  const value = raw as Record<string, unknown>;
  const cap = Number(value.cacheCapBytes);
  if (!Number.isFinite(cap)) return { ...DEFAULT_STORAGE };
  return { cacheCapBytes: Math.round(Math.min(MAX_CACHE_CAP, Math.max(MIN_CACHE_CAP, cap))) };
}

const RESOLUTIONS = ['720p', '1080p', '1440p', '2160p'] as const;
const ENCODERS = ['auto', 'gpu', 'cpu'] as const;

export function normalizeRender(raw: unknown): RenderSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_RENDER };
  const value = raw as Record<string, unknown>;
  const aspect =
    value.aspect === '9:16' ? '9:16' : value.aspect === '1:1' ? '1:1' : '16:9';
  const fps = FPS_VALUES.includes(Number(value.fps)) ? Number(value.fps) : DEFAULT_RENDER.fps;
  const resolution = RESOLUTIONS.includes(value.resolution as (typeof RESOLUTIONS)[number])
    ? (value.resolution as RenderSettings['resolution'])
    : DEFAULT_RENDER.resolution;
  const encoder = ENCODERS.includes(value.encoder as (typeof ENCODERS)[number])
    ? (value.encoder as RenderSettings['encoder'])
    : DEFAULT_RENDER.encoder;
  return {
    aspect,
    resolution,
    fps,
    encoder,
    crossfadeSec: Math.round(num(value.crossfadeSec, DEFAULT_RENDER.crossfadeSec, 0, 2) * 10) / 10,
    motionStrength: Math.round(num(value.motionStrength, DEFAULT_RENDER.motionStrength, 0, 100)),
    pauseBetweenScenesSec: Math.round(num(value.pauseBetweenScenesSec, DEFAULT_RENDER.pauseBetweenScenesSec, 0, 5) * 10) / 10,
    endSilenceSec: Math.round(num(value.endSilenceSec, DEFAULT_RENDER.endSilenceSec, 0, 10) * 10) / 10,
    chapterTitles: typeof value.chapterTitles === 'boolean' ? value.chapterTitles : DEFAULT_RENDER.chapterTitles,
    titleFontPath: str(value.titleFontPath).trim(),
    burnCaptions: typeof value.burnCaptions === 'boolean' ? value.burnCaptions : DEFAULT_RENDER.burnCaptions,
    ffmpegPath: str(value.ffmpegPath).trim(),
  };
}

function normalizeHttpUrl(value: unknown, fallback: string): string {
  const raw = str(value).trim();
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return fallback;
    const host = url.hostname.toLowerCase();
    if (host.startsWith('169.254.') || host.startsWith('[fe80:') || host === 'metadata.google.internal') {
      return fallback;
    }
    if (url.protocol === 'https:' || (url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(host))) {
      return url.toString().replace(/\/$/, '');
    }
  } catch {
    /* fall through */
  }
  return fallback;
}

export function normalizeImages(raw: unknown): ImageGenerationSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_IMAGES };
  const value = raw as Record<string, unknown>;
  return {
    engineUrl: normalizeHttpUrl(value.engineUrl, DEFAULT_IMAGES.engineUrl),
    workflow: str(value.workflow).trim(),
    width: Math.round(num(value.width, DEFAULT_IMAGES.width, 64, 8192)),
    height: Math.round(num(value.height, DEFAULT_IMAGES.height, 64, 8192)),
    timeoutSec: Math.round(num(value.timeoutSec, DEFAULT_IMAGES.timeoutSec, 10, 3600)),
  };
}

export function normalizeVideoScenes(raw: unknown): VideoSceneSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VIDEO_SCENES };
  const value = raw as Record<string, unknown>;
  const behavior =
    value.shortClipBehavior === 'freeze' || value.shortClipBehavior === 'trim'
      ? value.shortClipBehavior
      : 'loop';
  return {
    workflow: str(value.workflow).trim(),
    maxChainedClips: Math.round(num(value.maxChainedClips, DEFAULT_VIDEO_SCENES.maxChainedClips, 1, 20)),
    shortClipBehavior: behavior,
    width: Math.round(num(value.width, DEFAULT_VIDEO_SCENES.width, 64, 8192)),
    height: Math.round(num(value.height, DEFAULT_VIDEO_SCENES.height, 64, 8192)),
    frames: Math.round(num(value.frames, 0, 0, 10000)),
    negativePrompt: str(value.negativePrompt, DEFAULT_VIDEO_SCENES.negativePrompt),
  };
}

export function normalizeAudio(raw: unknown): AudioGenerationSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_AUDIO };
  const value = raw as Record<string, unknown>;
  return {
    musicVolume: Math.round(num(value.musicVolume, DEFAULT_AUDIO.musicVolume, 0, 100)),
    voiceDevice: value.voiceDevice === 'gpu' ? 'gpu' : 'cpu',
    emotion: Math.round(num(value.emotion, DEFAULT_AUDIO.emotion, 0, 100)),
    pacing: Math.round(num(value.pacing, DEFAULT_AUDIO.pacing, 0, 100)),
    variation: Math.round(num(value.variation, DEFAULT_AUDIO.variation, 0, 100)),
    pauseBetweenSentencesSec:
      Math.round(num(value.pauseBetweenSentencesSec, DEFAULT_AUDIO.pauseBetweenSentencesSec, 0, 2) * 10) / 10,
  };
}

export function normalizeVideoDefaults(raw: unknown): NewVideoDefaults {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VIDEO_DEFAULTS };
  const value = raw as Record<string, unknown>;
  return {
    voice: str(value.voice, DEFAULT_VIDEO_DEFAULTS.voice) || DEFAULT_VIDEO_DEFAULTS.voice,
    voiceEffect: str(value.voiceEffect, DEFAULT_VIDEO_DEFAULTS.voiceEffect),
    studioClean: typeof value.studioClean === 'boolean' ? value.studioClean : DEFAULT_VIDEO_DEFAULTS.studioClean,
  };
}

export function normalizeCostGuard(raw: unknown): CostGuardSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_COST_GUARD };
  return {
    autoPauseOverEstimate:
      typeof (raw as Record<string, unknown>).autoPauseOverEstimate === 'boolean'
        ? Boolean((raw as Record<string, unknown>).autoPauseOverEstimate)
        : DEFAULT_COST_GUARD.autoPauseOverEstimate,
  };
}

export function normalizeBackup(raw: unknown): BackupSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BACKUP };
  return {
    notifyWhenDone: typeof (raw as Record<string, unknown>).notifyWhenDone === 'boolean'
      ? Boolean((raw as Record<string, unknown>).notifyWhenDone)
      : DEFAULT_BACKUP.notifyWhenDone,
    soundWhenDone:
      typeof (raw as Record<string, unknown>).soundWhenDone === 'boolean'
        ? Boolean((raw as Record<string, unknown>).soundWhenDone)
        : DEFAULT_BACKUP.soundWhenDone,
    crashReports:
      typeof (raw as Record<string, unknown>).crashReports === 'boolean'
        ? Boolean((raw as Record<string, unknown>).crashReports)
        : DEFAULT_BACKUP.crashReports,
  };
}

/**
 * Upgrade a stored config object in place-free fashion. Each entry takes the
 * previous shape and returns the next one, so a config written by an older
 * build is never rejected and never loses a value it can still understand.
 */
const CONFIG_MIGRATIONS: { from: number; to: number; run(raw: Record<string, unknown>): Record<string, unknown> }[] = [
  {
    // v1 had only `version: 1` and no schemaVersion. Everything else is the same.
    from: 1,
    to: 2,
    run(raw) {
      return { ...raw, schemaVersion: 2 };
    },
  },
];

export interface MigrateResult {
  raw: Record<string, unknown> | null;
  from: number;
  to: number;
  migrated: boolean;
  issues: string[];
}

/**
 * Bring any stored config up to SETTINGS_VERSION. A file from the future is
 * kept as-is (we only add what we understand) and reported.
 */
export function migrateConfig(input: unknown): MigrateResult {
  const issues: string[] = [];
  if (!input || typeof input !== 'object') {
    return { raw: null, from: 0, to: SETTINGS_VERSION, migrated: false, issues };
  }
  let raw = { ...(input as Record<string, unknown>) };
  const declared = Number(raw.schemaVersion ?? raw.version);
  let from = Number.isFinite(declared) && declared > 0 ? Math.floor(declared) : 0;
  const startedAt = from;

  if (from > SETTINGS_VERSION) {
    issues.push(
      `This config was written by a newer version (schema ${from}). Unknown settings are kept but not used.`,
    );
    return { raw, from, to: SETTINGS_VERSION, migrated: false, issues };
  }
  if (from === 0) {
    // Pre-versioned file: treat it as v1 so the v1→v2 step still runs.
    from = 1;
    raw = { ...raw, version: 1 };
  }
  while (from < SETTINGS_VERSION) {
    const step = CONFIG_MIGRATIONS.find((entry) => entry.from === from);
    if (!step) {
      issues.push(`No migration from config schema ${from}; keeping known settings only.`);
      break;
    }
    raw = step.run(raw);
    from = step.to;
  }
  return { raw, from: startedAt, to: SETTINGS_VERSION, migrated: startedAt !== from, issues };
}

export function normalizeAppearance(raw: unknown): AppearanceSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_APPEARANCE };
  const value = raw as Record<string, unknown>;
  const hex = (v: unknown, fb: string) =>
    typeof v === 'string' && /^#[0-9a-fA-F]{3,6}$/.test(v.trim()) ? v.trim() : fb;
  const toggle: ToggleStyle =
    value.toggleStyle === 'square' || value.toggleStyle === 'compact' ? value.toggleStyle : 'pill';
  return {
    backgroundColor: hex(value.backgroundColor, DEFAULT_APPEARANCE.backgroundColor),
    textColor: hex(value.textColor, DEFAULT_APPEARANCE.textColor),
    accentColor: hex(value.accentColor, DEFAULT_APPEARANCE.accentColor),
    toggleStyle: toggle,
  };
}

export function normalizeVoiceCloningConsent(raw: unknown): { firstRunAccepted: boolean; acceptedAt: number | null } {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VOICE_CLONING_CONSENT };
  const value = raw as Record<string, unknown>;
  const firstRunAccepted = Boolean(value.firstRunAccepted);
  const acceptedAt = typeof value.acceptedAt === 'number' && Number.isFinite(value.acceptedAt) ? value.acceptedAt : null;
  return { firstRunAccepted, acceptedAt };
}

/** Coerce anything read from disk or IPC into a valid AppSettings. Never throws. */
export function normalizeSettings(input: unknown, outputDir: string): AppSettings {
  const base = defaultSettings(outputDir);
  const { raw, issues } = migrateConfig(input);
  void issues;
  if (!raw) return base;
  const theme: Theme = THEMES.includes(raw.theme as Theme) ? (raw.theme as Theme) : base.theme;
  const language: Language = LANGUAGES.some((l) => l.id === raw.language) ? (raw.language as Language) : base.language;
  const dir = typeof raw.outputDir === 'string' && raw.outputDir.trim() ? raw.outputDir : base.outputDir;
  const lastPage = typeof raw.lastPage === 'string' && PAGE_IDS.has(raw.lastPage) ? raw.lastPage : base.lastPage;
  const installMode = raw.installMode === 'local' ? 'local' : 'cloud';
  return {
    version: 1,
    schemaVersion: SETTINGS_VERSION,
    theme,
    language,
    outputDir: dir,
    lastPage,
    installMode,
    modelRouting: Object.fromEntries(ROUTED_TASKS.flatMap((kind) => {
      const value = (raw.modelRouting as Record<string, unknown> | undefined)?.[kind];
      return typeof value === 'string' && value.length <= 512 ? [[kind, value]] : [];
    })),
    narration: normalizeNarration(raw.narration),
    whisper: normalizeWhisper(raw.whisper),
    render: normalizeRender(raw.render),
    look: normalizeLook(raw.look),
    storage: normalizeStorage(raw.storage),
    images: normalizeImages(raw.images),
    videoScenes: normalizeVideoScenes(raw.videoScenes),
    audio: normalizeAudio(raw.audio),
    videoDefaults: normalizeVideoDefaults(raw.videoDefaults),
    backup: normalizeBackup(raw.backup),
    costGuard: normalizeCostGuard(raw.costGuard),
    appearance: normalizeAppearance(raw.appearance),
    voiceCloningConsent: normalizeVoiceCloningConsent(raw.voiceCloningConsent),
    usageTelemetryOptIn: Boolean(raw.usageTelemetryOptIn),
    lastSeenVersion: typeof raw.lastSeenVersion === 'string' && raw.lastSeenVersion.trim() ? raw.lastSeenVersion.trim() : null,
  };
}

/** Apply a partial patch with the same validation rules. Unknown keys are ignored. */
export function mergeSettings(current: AppSettings, patch: unknown): AppSettings {
  if (!patch || typeof patch !== 'object') return current;
  const p = patch as Record<string, unknown>;
  return normalizeSettings({ ...current, ...p, version: 1 }, current.outputDir);
}
