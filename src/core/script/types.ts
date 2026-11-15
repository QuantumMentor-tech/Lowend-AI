// Types for the script DSL. Pure TypeScript, no Electron or DOM imports.

export const WORDS_PER_MINUTE = 150;
export const MAX_SCENE_SEC = 25;

export interface DialogueLine {
  /** Resolved cast id, or null when the speaker is not in the cast. */
  speakerId: string | null;
  /** Speaker name exactly as written in the script. */
  speaker: string;
  text: string;
  /** 1-based source line (0 when created by an edit). */
  line: number;
}

export interface Scene {
  idx: number;
  chapter: string;
  narration: string;
  imgPrompt: string;
  /** Place id from @mentions, inherited from the previous scene when none. null if none ever set. */
  placeId: string | null;
  characterIds: string[];
  dialogue: DialogueLine[];
  estDurationSec: number;
  /** 1-based source line range (0 when created by an edit). */
  startLine: number;
  endLine: number;
}

export interface Entity {
  id: string;
  name: string;
  description: string;
  line: number;
}

export type Severity = 'error' | 'warning' | 'info';

export type DiagCode =
  | 'malformed-tag'
  | 'unknown-tag'
  | 'trailing-text'
  | 'duplicate-tag'
  | 'duplicate-entity'
  | 'missing-title'
  | 'missing-cast-description'
  | 'missing-place-description'
  | 'unknown-name'
  | 'empty-dialogue'
  | 'scene-too-long'
  | 'empty-narration'
  | 'missing-img';

/** A text edit expressed against the ORIGINAL script lines (1-based). */
export type LineEdit =
  | { type: 'replaceLine'; line: number; text: string }
  | { type: 'insertBefore'; line: number; text: string }
  | { type: 'deleteLine'; line: number }
  | { type: 'append'; text: string };

export interface Fix {
  /** Stable id; the UI translates it via i18n key `fix.<id>` using `params`. */
  id: string;
  params?: Record<string, string>;
  /** English fallback text (used in tests and logs). */
  label: string;
  edits: LineEdit[];
}

export interface Diagnostic {
  /** 1-based line number; 0 means whole script. */
  line: number;
  severity: Severity;
  code: DiagCode;
  message: string;
  /** Extra data for display, e.g. the offending name. */
  detail?: string;
  fixes?: Fix[];
}

export interface ParsedScript {
  title: string;
  thumbnail: string;
  cast: Entity[];
  places: Entity[];
  scenes: Scene[];
  diagnostics: Diagnostic[];
  wordCount: number;
  totalDurationSec: number;
}

export interface EntityContext {
  cast: Entity[];
  places: Entity[];
}
