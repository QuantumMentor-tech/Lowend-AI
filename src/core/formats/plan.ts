// Format planners. Each one is pure: text in, a plan out. The pipeline then
// treats a rhyme, a doodle and a trailer exactly like a story, so pictures,
// narration and the timeline need no special cases.
import type {
  DoodleBeat,
  DoodlePlan,
  DoodleSettings,
  RhymeBeat,
  RhymeLine,
  RhymeLinesPerPicture,
  RhymePlan,
  RhymePlanSettings,
  RhymeSettings,
  TrailerBeat,
  TrailerCut,
  TrailerPlan,
  TrailerSettings,
} from '../../shared/formats';
import { RHYME_LINES_PER_PICTURE } from '../../shared/formats';
import { countWords, estimateDurationSec } from '../script';
import { openingText } from '../hooks/analyze';
import { applyRhymeTimings } from './karaoke';

/* --------------------------------------------------------------- rhyme */

function rhymePlanSettings(
  settings: Pick<RhymeSettings, 'musicStyle' | 'customStyle' | 'singer' | 'karaoke' | 'lyricsSource'> | undefined,
): RhymePlanSettings {
  return {
    musicStyle: settings?.musicStyle ?? 'kids',
    customStyle: settings?.customStyle ?? '',
    singer: settings?.singer ?? null,
    karaoke: settings?.karaoke ?? true,
    lyricsSource: settings?.lyricsSource ?? 'paste',
  };
}

/**
 * Split pasted lyrics into lines and stanzas. A blank line starts a new stanza;
 * a line that is only punctuation or a section label ("[Chorus]") is dropped.
 */
export function parseLyrics(lyrics: string): RhymeLine[] {
  const raw = String(lyrics ?? '').split(/\r\n|\r|\n/);
  const lines: RhymeLine[] = [];
  let stanza = 0;
  for (const entry of raw) {
    const text = entry.trim();
    if (!text) {
      stanza += 1;
      continue;
    }
    if (/^[[(].*[\])]$/.test(text)) continue;
    lines.push({ index: lines.length + 1, text, stanza });
  }
  return lines;
}

export function coerceLinesPerPicture(value: unknown): RhymeLinesPerPicture {
  const n = Number(value);
  return (RHYME_LINES_PER_PICTURE as readonly number[]).includes(n) ? (n as RhymeLinesPerPicture) : 2;
}

/**
 * Group lines into picture beats. Two lines per picture is the default because
 * a couplet is the smallest unit that still reads as a whole thought.
 */
export function planRhyme(input: {
  lyrics: string;
  linesPerPicture?: RhymeLinesPerPicture;
  settings?: Pick<RhymeSettings, 'karaoke' | 'musicStyle' | 'customStyle' | 'singer' | 'lyricsSource'>;
}): RhymePlan {
  const per = coerceLinesPerPicture(input.linesPerPicture);
  const lines = parseLyrics(input.lyrics);
  const warnings: string[] = [];
  const beats: RhymeBeat[] = [];

  if (lines.length === 0) {
    warnings.push('There are no lyrics yet. Paste them or write them with AI first.');
    return {
      lines: [],
      beats: [],
      pictureCount: 0,
      estimatedSec: 0,
      settings: rhymePlanSettings(input.settings),
      warnings,
    };
  }

  for (let i = 0; i < lines.length; i += per) {
    const slice = lines.slice(i, i + per);
    const stanza = slice[0].stanza;
    const text = slice.map((line) => line.text).join(' / ');
    beats.push({
      index: beats.length,
      stanza,
      lines: slice,
      picturePrompt: rhymePicturePrompt(text, stanza),
      durationSec: 0,
    });
  }

  const words = lines.reduce((sum, line) => sum + countWords(line.text), 0);
  const estimatedSec = estimateDurationSec(words);
  if (estimatedSec > 300) warnings.push('A rhyme over five minutes is hard to keep catchy; consider trimming it.');
  if (lines.some((line) => countWords(line.text) > 14)) {
    warnings.push('Some lines are long for a rhyme; shorter lines are easier to sing and to caption.');
  }
  if (input.settings?.karaoke === false) {
    warnings.push('Word-by-word captions are off; the rhyme will use ordinary timed captions.');
  }
  const style =
    input.settings?.musicStyle === 'custom' ? input.settings.customStyle.trim() : input.settings?.musicStyle;
  if (style) warnings.push('Music direction: ' + style + '.');
  if (input.settings?.singer) {
    warnings.push('Singer: ' + input.settings.singer.voice + ' via ' + input.settings.singer.provider + '.');
  }
  if (input.settings?.lyricsSource === 'ai')
    warnings.push('These lyrics were written with AI; review them before publishing.');

  // Every beat gets a real duration here, so the picture plan and the karaoke
  // timings come from one number instead of two guesses.
  return applyRhymeTimings({
    lines,
    beats,
    pictureCount: beats.length,
    estimatedSec,
    settings: rhymePlanSettings(input.settings),
    warnings,
  });
}

/** A concrete, drawable prompt for one rhyme beat: no metaphor, only images. */
export function rhymePicturePrompt(text: string, stanza: number): string {
  return (
    'Bright, friendly children’s book illustration for a rhyme' +
    (stanza > 0 ? ', verse ' + (stanza + 1) : '') +
    '. Show exactly this moment: ' +
    text +
    '. Simple shapes, warm colours, one clear subject, no text in the picture.'
  );
}

/* -------------------------------------------------------------- doodle */

/** A doodle picture should land roughly every two seconds. */
export const DOODLE_SECONDS_PER_PICTURE = 2;

const DOODLE_STYLE: Record<DoodleSettings['style'], string> = {
  stick: 'minimal stick-figure drawing, black lines on white, one idea per frame',
  doodle: 'hand-drawn doodle explainer, marker lines, two accent colours',
  whiteboard: 'whiteboard sketch, clean black marker, simple icons',
};

/** Sentences of a narration fragment, longest first for card text. */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Break narration into beats of about `secondsPerPicture`. A beat never spans
 * two scenes: an explainer that jumps mid-idea is unreadable.
 */
export function planDoodle(input: {
  scenes: { idx: number; chapter: string; narration: string; imgPrompt: string; estDurationSec: number }[];
  settings: DoodleSettings;
}): DoodlePlan {
  const seconds = Math.max(0.5, Math.min(10, Number(input.settings.secondsPerPicture) || DOODLE_SECONDS_PER_PICTURE));
  const style = DOODLE_STYLE[input.settings.style] ?? DOODLE_STYLE.doodle;
  const warnings: string[] = [];
  const beats: DoodleBeat[] = [];

  const ordered = [...input.scenes].sort((a, b) => a.idx - b.idx);
  for (const scene of ordered) {
    const narration = (scene.narration ?? '').trim();
    const total = Math.max(seconds, scene.estDurationSec || 0);
    const parts = Math.max(1, Math.round(total / seconds));
    const sentences = splitSentences(narration);

    // Prefer whole sentences per beat; fall back to splitting words evenly so a
    // long unpunctuated line still gets several pictures.
    const chunks: string[] = [];
    if (sentences.length >= parts) {
      const per = Math.ceil(sentences.length / parts);
      for (let i = 0; i < sentences.length; i += per) chunks.push(sentences.slice(i, i + per).join(' '));
    } else if (narration) {
      const words = narration.split(/\s+/).filter(Boolean);
      const size = Math.max(1, Math.ceil(words.length / parts));
      for (let i = 0; i < words.length; i += size) chunks.push(words.slice(i, i + size).join(' '));
    } else {
      chunks.push(scene.imgPrompt?.trim() || scene.chapter || 'an empty frame');
    }

    for (const chunk of chunks) {
      const card =
        input.settings.textCards && beats.filter((beat) => beat.sceneIdx === scene.idx).length === 0
          ? shortCard(chunk)
          : null;
      beats.push({
        index: beats.length,
        sceneIdx: scene.idx,
        text: chunk,
        picturePrompt: doodlePicturePrompt(chunk, style),
        durationSec: Math.round(Math.max(0.4, total / chunks.length) * 100) / 100,
        card,
      });
    }
  }

  if (beats.length === 0) warnings.push('There is no narration to illustrate yet.');
  if (beats.length > 400) warnings.push('Over 400 pictures: this build will take a long time and cost a lot.');
  if (!input.settings.hardCuts)
    warnings.push('Doodle explainers read best with hard cuts; crossfades soften the beat.');

  return {
    beats,
    pictureCount: beats.length,
    durationSec: Math.round(beats.reduce((sum, beat) => sum + beat.durationSec, 0) * 100) / 100,
    transitionSec: input.settings.hardCuts ? 0 : 0.25,
    warnings,
  };
}

/** Card text: the first clause, trimmed to something readable on screen. */
export function shortCard(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const firstClause = clean.split(/[,;:—–]|\s-\s/)[0] ?? clean;
  const words = firstClause.split(' ').filter(Boolean).slice(0, 6).join(' ');
  return words.replace(/[.,!?]+$/, '');
}

export function doodlePicturePrompt(text: string, style: string): string {
  return 'Simple explainer frame, ' + style + '. Illustrate this idea literally: ' + text + '. No text, no watermark.';
}

/* ------------------------------------------------------------- trailer */

const ASPECT_SIZE: Record<'16:9' | '9:16', { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
};

/** Beats a trailer is built from, before it is trimmed to the target length. */
const HOOK_SEC = 3;
const TITLE_SEC = 2.5;
const END_SEC = 2.5;
const MIN_HIGHLIGHT_SEC = 1.2;

export function planTrailer(input: {
  title: string;
  thumbnail: string;
  scenes: { idx: number; chapter: string; narration: string; imgPrompt: string; estDurationSec: number }[];
  settings: TrailerSettings;
}): TrailerPlan {
  const warnings: string[] = [];
  const target = Math.max(10, Math.min(180, Number(input.settings.targetSec) || 45));
  const ordered = [...input.scenes].sort((a, b) => a.idx - b.idx);
  const hook = openingText(ordered.map((scene) => scene.narration).join('\n'), 20) || input.title;

  if (ordered.length === 0) {
    warnings.push('There are no scenes yet, so the trailer can only show cards.');
  }

  const beats: TrailerBeat[] = [];
  if (hook.trim()) {
    beats.push({
      index: 0,
      sceneIdx: ordered[0]?.idx ?? null,
      kind: 'hook',
      text: hook,
      picturePrompt: ordered[0]?.imgPrompt?.trim() || hook,
      durationSec: HOOK_SEC,
    });
  }
  if (input.settings.includeTitleCard) {
    beats.push({
      index: beats.length,
      sceneIdx: null,
      kind: 'title',
      text: input.title || 'Untitled',
      picturePrompt: input.thumbnail?.trim() || 'A bold, simple title card background.',
      durationSec: TITLE_SEC,
    });
  }

  // Highlights: spread across the whole script so the trailer is not all opening.
  const budget =
    target - beats.reduce((sum, beat) => sum + beat.durationSec, 0) - (input.settings.includeEndCard ? END_SEC : 0);
  const wanted = Math.max(0, Math.floor(budget / Math.max(MIN_HIGHLIGHT_SEC, 2)));
  const picks = pickSpread(ordered, wanted);
  for (const scene of picks) {
    beats.push({
      index: beats.length,
      sceneIdx: scene.idx,
      kind: 'highlight',
      text: openingText(scene.narration, 16) || scene.imgPrompt,
      picturePrompt: scene.imgPrompt?.trim() || scene.narration,
      durationSec: 2,
    });
  }

  if (input.settings.includeEndCard) {
    beats.push({
      index: beats.length,
      sceneIdx: null,
      kind: 'end',
      text: 'Watch the full video',
      picturePrompt: 'A simple end card with room for a call to action.',
      durationSec: END_SEC,
    });
  }

  // Normalise the highlight durations so the cut lands on the target length.
  const fixedSec = beats.filter((beat) => beat.kind !== 'highlight').reduce((sum, beat) => sum + beat.durationSec, 0);
  const highlights = beats.filter((beat) => beat.kind === 'highlight');
  if (highlights.length > 0) {
    const each = Math.max(MIN_HIGHLIGHT_SEC, (target - fixedSec) / highlights.length);
    for (const beat of highlights) beat.durationSec = Math.round(each * 100) / 100;
  }

  const total = Math.round(beats.reduce((sum, beat) => sum + beat.durationSec, 0) * 100) / 100;
  if (total < target * 0.6) warnings.push('The script is short for a ' + target + 's trailer; the cut is shorter.');
  if (input.settings.aspects.length === 0) warnings.push('Pick at least one shape: 16:9, 9:16 or both.');

  const aspects = input.settings.aspects.length ? input.settings.aspects : (['16:9'] as const);
  const cuts: TrailerCut[] = aspects.map((aspect) => ({
    aspect,
    width: ASPECT_SIZE[aspect].width,
    height: ASPECT_SIZE[aspect].height,
    // Each shape gets its own copy, so a later edit of one cut cannot affect the other.
    beats: beats.map((beat) => ({ ...beat })),
    durationSec: total,
  }));

  return { hook, cuts, warnings };
}

/** Evenly spread picks across a list, so a trailer samples the whole story. */
function pickSpread<T>(items: T[], count: number): T[] {
  if (count <= 0 || items.length === 0) return [];
  if (count >= items.length) return [...items];
  const out: T[] = [];
  const step = items.length / count;
  for (let i = 0; i < count; i++) out.push(items[Math.min(items.length - 1, Math.floor(i * step))]);
  return out;
}
