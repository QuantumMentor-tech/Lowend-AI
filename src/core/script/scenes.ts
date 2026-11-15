// Pure operations on a list of scenes (used by the Storyboard) plus script serialization.
// Every operation returns a NEW array with derived fields (idx, characterIds, placeId, duration)
// recomputed, and never throws; invalid arguments return the input unchanged.
import type { DialogueLine, Entity, EntityContext, Scene } from './types';
import { finalizeScenes, resolveCastId } from './text';
import type { RawScene } from './text';

export interface Project {
  title: string;
  thumbnail: string;
  cast: Entity[];
  places: Entity[];
  scenes: Scene[];
}

export type ScenePatch = Partial<{
  chapter: string;
  narration: string;
  imgPrompt: string;
  dialogue: { speaker: string; text: string }[];
}>;

function toRaw(s: Scene): RawScene {
  return {
    chapter: s.chapter,
    narration: s.narration,
    imgPrompt: s.imgPrompt,
    dialogue: s.dialogue.map((d) => ({ ...d })),
    startLine: 0,
    endLine: 0,
  };
}

function rebuild(raws: RawScene[], ctx: EntityContext): Scene[] {
  return finalizeScenes(raws, ctx);
}

function inRange(scenes: Scene[], i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < scenes.length;
}

export function moveScene(scenes: Scene[], from: number, to: number, ctx: EntityContext): Scene[] {
  if (!inRange(scenes, from) || !Number.isInteger(to)) return scenes;
  const target = Math.max(0, Math.min(scenes.length - 1, to));
  if (target === from) return scenes;
  const raws = scenes.map(toRaw);
  const [item] = raws.splice(from, 1);
  raws.splice(target, 0, item);
  return rebuild(raws, ctx);
}

export function updateScene(scenes: Scene[], idx: number, patch: ScenePatch, ctx: EntityContext): Scene[] {
  if (!inRange(scenes, idx)) return scenes;
  const raws = scenes.map(toRaw);
  const r = raws[idx];
  if (patch.chapter !== undefined) r.chapter = patch.chapter;
  // Newlines become spaces; text is NOT trimmed so a user can type a space at the end while editing.
  if (patch.narration !== undefined) r.narration = patch.narration.replace(/\s*\n\s*/g, ' ');
  if (patch.imgPrompt !== undefined) r.imgPrompt = patch.imgPrompt.replace(/\s*\n\s*/g, ' ');
  if (patch.dialogue !== undefined) {
    r.dialogue = patch.dialogue
      .filter((d) => d.text.trim() !== '' && d.speaker.trim() !== '')
      .map((d): DialogueLine => ({
        speaker: d.speaker.trim(),
        text: d.text.trim(),
        speakerId: resolveCastId(d.speaker, ctx),
        line: 0,
      }));
  }
  return rebuild(raws, ctx);
}

export function deleteScene(scenes: Scene[], idx: number, ctx: EntityContext): Scene[] {
  if (!inRange(scenes, idx)) return scenes;
  return rebuild(scenes.filter((_, i) => i !== idx).map(toRaw), ctx);
}

/** Merge scene idx with the scene after it. Keeps the first scene's chapter; uses the first non-empty image prompt. */
export function mergeScenes(scenes: Scene[], idx: number, ctx: EntityContext): Scene[] {
  if (!inRange(scenes, idx) || !inRange(scenes, idx + 1)) return scenes;
  const a = toRaw(scenes[idx]);
  const b = toRaw(scenes[idx + 1]);
  const merged: RawScene = {
    chapter: a.chapter,
    narration: [a.narration, b.narration].filter(Boolean).join(' '),
    imgPrompt: a.imgPrompt || b.imgPrompt,
    dialogue: [...a.dialogue, ...b.dialogue],
    startLine: 0,
    endLine: 0,
  };
  const raws = scenes.map(toRaw);
  raws.splice(idx, 2, merged);
  return rebuild(raws, ctx);
}

/**
 * Split scene idx in two. The second scene repeats the chapter and image prompt.
 * `offset` is a character offset into the narration (e.g. a text cursor). When it is missing or
 * not strictly inside the narration, the split goes at the sentence end nearest the middle
 * (or the word boundary nearest the middle). Dialogue stays with the first scene, except when the
 * narration is too short to split, in which case the dialogue list is halved.
 */
export function splitScene(scenes: Scene[], idx: number, ctx: EntityContext, offset?: number): Scene[] {
  if (!inRange(scenes, idx)) return scenes;
  const s = toRaw(scenes[idx]);
  const text = s.narration;
  let first: RawScene;
  let second: RawScene;

  if (text.trim().split(/\s+/).filter(Boolean).length >= 2) {
    let cut = typeof offset === 'number' && Number.isFinite(offset) ? Math.floor(offset) : -1;
    if (cut <= 0 || cut >= text.length || !text.slice(0, cut).trim() || !text.slice(cut).trim()) {
      cut = autoCut(text);
    }
    const left = text.slice(0, cut).trim();
    const right = text.slice(cut).trim();
    if (!left || !right) return scenes;
    first = { ...s, narration: left };
    second = { ...s, narration: right, dialogue: [] };
  } else if (s.dialogue.length >= 2) {
    const half = Math.ceil(s.dialogue.length / 2);
    first = { ...s, dialogue: s.dialogue.slice(0, half) };
    second = { ...s, narration: '', dialogue: s.dialogue.slice(half) };
  } else {
    return scenes;
  }
  const raws = scenes.map(toRaw);
  raws.splice(idx, 1, first, second);
  return rebuild(raws, ctx);
}

function autoCut(text: string): number {
  const mid = text.length / 2;
  let best = -1;
  let bestDiff = Infinity;
  const re = /[.!?…]+["'”’)]*\s+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const pos = m.index + m[0].length;
    if (pos >= text.length) continue;
    const diff = Math.abs(pos - mid);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = pos;
    }
  }
  if (best > 0) return best;
  const spaces: number[] = [];
  for (let i = 1; i < text.length - 1; i++) if (/\s/.test(text[i])) spaces.push(i);
  if (!spaces.length) return Math.floor(mid);
  return spaces.reduce((p, c) => (Math.abs(c - mid) < Math.abs(p - mid) ? c : p), spaces[0]);
}

/** Parse "Name: text" lines (leading @ optional) used by the storyboard dialogue editor. */
export function parseDialogueText(text: string): { speaker: string; text: string }[] {
  const out: { speaker: string; text: string }[] = [];
  for (const raw of String(text ?? '').split(/\r\n|\r|\n/)) {
    const m = /^\s*@?([^:：]{1,40})[:：]\s*(.+?)\s*$/.exec(raw);
    if (m && m[1].trim()) out.push({ speaker: m[1].trim(), text: m[2] });
  }
  return out;
}

export function dialogueToText(d: DialogueLine[]): string {
  return d.map((x) => `${x.speaker}: ${x.text}`).join('\n');
}

/**
 * Serialize a project back to script text. Known limitation: narration that starts with
 * '[', '#' or '@' would be re-read as a tag/chapter/dialogue.
 */
export function serializeScript(p: Project): string {
  const out: string[] = [];
  if (p.title) out.push(`[TITLE: ${p.title}]`);
  if (p.thumbnail) out.push(`[THUMBNAIL: ${p.thumbnail}]`);
  for (const c of p.cast) out.push(`[CAST: ${c.name} = ${c.description}]`);
  for (const pl of p.places) out.push(`[PLACE: ${pl.name} = ${pl.description}]`);
  if (out.length) out.push('');
  let chapter = '';
  p.scenes.forEach((s, i) => {
    if (s.chapter && s.chapter !== chapter) {
      out.push(`# ${s.chapter}`);
      chapter = s.chapter;
    }
    if (s.imgPrompt) out.push(`[IMG: ${s.imgPrompt}]`);
    if (s.narration) out.push(s.narration);
    for (const d of s.dialogue) out.push(`@${d.speaker}: ${d.text}`);
    if (i < p.scenes.length - 1) out.push('');
  });
  return out.join('\n');
}
