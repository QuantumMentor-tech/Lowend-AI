// Small text helpers shared by parser, doctor and scene operations.
import { WORDS_PER_MINUTE } from './types';
import type { DialogueLine, Entity, EntityContext, Scene } from './types';

export function slugify(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'x';
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function estimateDurationSec(words: number): number {
  return Math.round((words / WORDS_PER_MINUTE) * 60 * 10) / 10;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export interface Mention {
  /** Name as written (without the @). */
  raw: string;
  /** Matched known entity, or null if unknown. */
  entity: Entity | null;
  kind: 'cast' | 'place' | null;
  /** Offset of the '@' in the source string. */
  start: number;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/**
 * Find @mentions in text. Known names (possibly multi-word) are matched first,
 * longest first, case-insensitively. Unknown mentions fall back to a single word.
 * Never throws.
 */
export function findMentions(text: string, ctx: EntityContext): Mention[] {
  const out: Mention[] = [];
  const known: { entity: Entity; kind: 'cast' | 'place' }[] = [
    ...ctx.cast.map((entity) => ({ entity, kind: 'cast' as const })),
    ...ctx.places.map((entity) => ({ entity, kind: 'place' as const })),
  ]
    .filter((k) => k.entity.name.length > 0)
    .sort((a, b) => b.entity.name.length - a.entity.name.length);
  const lower = text.toLowerCase();
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('@', i);
    if (at === -1) break;
    i = at + 1;
    if (at > 0 && WORD_CHAR.test(text[at - 1])) continue; // e.g. an e-mail address
    let matched = false;
    for (const k of known) {
      const n = k.entity.name.toLowerCase();
      if (lower.startsWith(n, at + 1)) {
        const after = text[at + 1 + n.length];
        if (after === undefined || !WORD_CHAR.test(after)) {
          out.push({ raw: text.slice(at + 1, at + 1 + n.length), entity: k.entity, kind: k.kind, start: at });
          i = at + 1 + n.length;
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;
    const m = /^[\p{L}\p{N}_]+/u.exec(text.slice(at + 1));
    if (m) {
      out.push({ raw: m[0], entity: null, kind: null, start: at });
      i = at + 1 + m[0].length;
    }
  }
  return out;
}

export function uniq<T>(xs: T[]): T[] {
  return Array.from(new Set(xs));
}

/** Everything needed to build a scene before derived fields are computed. */
export interface RawScene {
  chapter: string;
  narration: string;
  imgPrompt: string;
  dialogue: DialogueLine[];
  startLine: number;
  endLine: number;
}

/**
 * Compute derived fields (characterIds, placeId, duration, idx) for a list of raw scenes.
 * The place is taken from the first place mentioned in the image prompt, else in the
 * narration; when a scene mentions none it inherits the previous scene's place.
 */
export function finalizeScenes(raws: RawScene[], ctx: EntityContext): Scene[] {
  const scenes: Scene[] = [];
  let lastPlace: string | null = null;
  raws.forEach((raw, idx) => {
    const fromImg = findMentions(raw.imgPrompt, ctx);
    const fromNarr = findMentions(raw.narration, ctx);
    const fromDlg = raw.dialogue.flatMap((d) => findMentions(d.text, ctx));
    const all = [...fromImg, ...fromNarr, ...fromDlg];
    const place = [...fromImg, ...fromNarr].find((m) => m.kind === 'place');
    const placeId = place?.entity ? place.entity.id : lastPlace;
    if (placeId) lastPlace = placeId;
    const dialogue = raw.dialogue.map((d) => ({ ...d, speakerId: resolveCastId(d.speaker, ctx) }));
    const characterIds = uniq([
      ...all.filter((m) => m.kind === 'cast' && m.entity).map((m) => m.entity!.id),
      ...dialogue.map((d) => d.speakerId).filter((x): x is string => x !== null),
    ]);
    const words = countWords(raw.narration) + dialogue.reduce((n, d) => n + countWords(d.text), 0);
    scenes.push({
      idx,
      chapter: raw.chapter,
      narration: raw.narration,
      imgPrompt: raw.imgPrompt,
      placeId: placeId ?? null,
      characterIds,
      dialogue,
      estDurationSec: estimateDurationSec(words),
      startLine: raw.startLine,
      endLine: raw.endLine,
    });
  });
  return scenes;
}

export function resolveCastId(name: string, ctx: EntityContext): string | null {
  const n = name.trim().toLowerCase();
  const hit = ctx.cast.find((c) => c.name.toLowerCase() === n);
  return hit ? hit.id : null;
}
