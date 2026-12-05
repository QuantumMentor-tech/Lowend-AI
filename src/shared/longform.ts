export interface LongFilmSettings {
  logline: string;
  runtimeMinutes: number;
  structure: 'three-act' | 'five-act';
  /** Optional user-written beat sheet; the planner fills it when empty. */
  beats: string[];
  costCapUsd: number;
  previewSequence: number | null;
}

export interface MicroDramaSettings {
  episodeCount: number;
  episodeSeconds: number;
  seasonArc: string;
  hook: string;
  cliffhanger: string;
  title: string;
  thumbnail: string;
  bigCaptions: boolean;
  fastCuts: boolean;
}

export interface StyleBible {
  styleId: string;
  musicStyle: string;
  colourGrade: string;
  notes: string;
}

export interface CharacterVoice {
  character: string;
  voice: string;
}

export interface LongFormState {
  film: LongFilmSettings;
  micro: MicroDramaSettings;
  styleBible: StyleBible;
  characterVoices: CharacterVoice[];
  voiceConsent: boolean;
  aiDisclosureAcknowledged: boolean;
}

export const DEFAULT_STYLE_BIBLE: StyleBible = {
  styleId: 'cinematic',
  musicStyle: 'cinematic',
  colourGrade: 'auto',
  notes: '',
};

export const DEFAULT_LONG_FORM: LongFormState = {
  film: {
    logline: '',
    runtimeMinutes: 10,
    structure: 'three-act',
    beats: [],
    costCapUsd: 5,
    previewSequence: null,
  },
  micro: {
    episodeCount: 12,
    episodeSeconds: 90,
    seasonArc: '',
    hook: '',
    cliffhanger: '',
    title: '',
    thumbnail: '',
    bigCaptions: true,
    fastCuts: true,
  },
  styleBible: { ...DEFAULT_STYLE_BIBLE },
  characterVoices: [],
  voiceConsent: false,
  aiDisclosureAcknowledged: false,
};

export const HONEST_EXPECTATIONS =
  'This app creates stylised animation and motion from stills. Short AI video clips are used only for key moments; it does not generate a continuous live-action film.';
