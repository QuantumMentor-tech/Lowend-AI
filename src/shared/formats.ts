// Video formats beyond the plain story: a kids rhyme, a doodle/stick explainer
// and a trailer. Each format has its own settings and produces a plan the
// existing pipeline (pictures, narration, timeline) can consume unchanged.
import type { MusicMood } from './music';
import type { AiResult } from './types';

export type VideoFormatId = 'story' | 'rhyme' | 'doodle' | 'trailer';

export const VIDEO_FORMATS: readonly VideoFormatId[] = ['story', 'rhyme', 'doodle', 'trailer'];

export const FORMAT_LABEL_KEY: Record<VideoFormatId, string> = {
  story: 'format.story.label',
  rhyme: 'format.rhyme.label',
  doodle: 'format.doodle.label',
  trailer: 'format.trailer.label',
};

/** One picture per N lyric lines: two keeps a rhyme readable without dragging. */
export const RHYME_LINES_PER_PICTURE = [1, 2, 4] as const;
export type RhymeLinesPerPicture = (typeof RHYME_LINES_PER_PICTURE)[number];

export interface RhymeSettings {
  /** Pasted lyrics, or the lyrics an AI wrote (kept for editing either way). */
  lyrics: string;
  lyricsSource: 'paste' | 'ai';
  /** Mood drives the generated music when no explicit style is chosen. */
  musicStyle: MusicMood | 'custom';
  /** Free-text style when `musicStyle` is 'custom'. */
  customStyle: string;
  /** Cloud music provider + singer voice; null means "decide automatically". */
  singer: { provider: string; voice: string; speed: number } | null;
  linesPerPicture: RhymeLinesPerPicture;
  /** Word-by-word highlight captions. */
  karaoke: boolean;
}

export interface RhymeLine {
  /** 1-based position in the lyric. */
  index: number;
  text: string;
  /** Stanza the line belongs to; a blank line starts a new one. */
  stanza: number;
}

export interface RhymeBeat {
  index: number;
  stanza: number;
  lines: RhymeLine[];
  /** Picture prompt built from the lines in this beat. */
  picturePrompt: string;
  /** How long the picture is held: the sung length of its lines. */
  durationSec: number;
}

/** The production choices carried with a rhyme plan, so the build can use them. */
export interface RhymePlanSettings {
  musicStyle: MusicMood | 'custom';
  customStyle: string;
  singer: { provider: string; voice: string; speed: number } | null;
  karaoke: boolean;
  lyricsSource: 'paste' | 'ai';
}

export interface RhymePlan {
  lines: RhymeLine[];
  beats: RhymeBeat[];
  pictureCount: number;
  /** Estimated length from the word count, before music exists. */
  estimatedSec: number;
  settings: RhymePlanSettings;
  warnings: string[];
}

export interface DoodleSettings {
  /** A new picture roughly this often. The format's whole look depends on it. */
  secondsPerPicture: number;
  /** Hard cuts instead of crossfades. */
  hardCuts: boolean;
  /** Draw a text card over the first beat of each scene. */
  textCards: boolean;
  style: 'stick' | 'doodle' | 'whiteboard';
}

export interface DoodleBeat {
  index: number;
  sceneIdx: number;
  /** Narration fragment this beat illustrates. */
  text: string;
  picturePrompt: string;
  durationSec: number;
  /** Short on-screen card text, when `textCards` is on. */
  card: string | null;
}

export interface DoodlePlan {
  beats: DoodleBeat[];
  pictureCount: number;
  durationSec: number;
  /** Crossfade the build should use: 0 for hard cuts. */
  transitionSec: number;
  warnings: string[];
}

export interface TrailerSettings {
  /** Target length of the cut, in seconds. */
  targetSec: number;
  /** One or both output shapes. */
  aspects: ('16:9' | '9:16')[];
  includeTitleCard: boolean;
  /** Close on a call to action card. */
  includeEndCard: boolean;
}

export interface TrailerBeat {
  index: number;
  /** Scene the beat is taken from; null for title/end cards. */
  sceneIdx: number | null;
  kind: 'hook' | 'highlight' | 'title' | 'end';
  text: string;
  picturePrompt: string;
  durationSec: number;
}

export interface TrailerCut {
  aspect: '16:9' | '9:16';
  width: number;
  height: number;
  beats: TrailerBeat[];
  durationSec: number;
}

export interface TrailerPlan {
  hook: string;
  cuts: TrailerCut[];
  warnings: string[];
}

export interface TrailerInput {
  projectId: string;
  title: string;
  thumbnail: string;
  scenes: {
    idx: number;
    chapter: string;
    narration: string;
    imgPrompt: string;
    estDurationSec: number;
  }[];
  settings: TrailerSettings;
}

export interface RhymeWriterInput {
  projectId: string;
  topic: string;
  minutes: number;
  tone: string;
  linesPerPicture: RhymeLinesPerPicture;
  settings: RhymeSettings;
}

export interface ExplainerWriterInput {
  projectId: string;
  topic: string;
  minutes: number;
  tone: string;
  settings: DoodleSettings;
  scenes: { idx: number; chapter: string; narration: string; imgPrompt: string; estDurationSec: number }[];
}

export interface WriterCallInfo {
  offeringId: string;
  provider: string;
  model: string;
  attempts: number;
  durationMs: number;
  cost: { estimated: number; actual: number; currency: string };
}

export interface RhymeWriterResult {
  lyrics: string;
  plan: RhymePlan;
  call: WriterCallInfo;
}

export interface ExplainerWriterResult {
  script: string;
  plan: DoodlePlan;
  call: WriterCallInfo;
}

export interface FormatsApi {
  /** Plan a rhyme: lyric lines, one picture per N lines, length estimate. */
  planRhyme(input: {
    lyrics: string;
    linesPerPicture: RhymeLinesPerPicture;
    settings?: RhymeSettings;
  }): Promise<RhymePlan>;
  /** Plan a doodle explainer: a beat about every two seconds, hard cuts. */
  planDoodle(input: {
    scenes: { idx: number; chapter: string; narration: string; imgPrompt: string; estDurationSec: number }[];
    settings: DoodleSettings;
  }): Promise<DoodlePlan>;
  /** Plan a trailer in one or both shapes. */
  planTrailer(input: TrailerInput): Promise<TrailerPlan>;
  /** Write lyrics with an LLM, then plan them deterministically. */
  writeRhyme(input: RhymeWriterInput): Promise<AiResult<RhymeWriterResult>>;
  /** Write an explainer script with an LLM, then plan the doodle. */
  writeExplainer(input: ExplainerWriterInput): Promise<AiResult<ExplainerWriterResult>>;
}
