// Robust parser for the script DSL. parseScript() NEVER throws, whatever the input.
//
// Grammar (one construct per line):
//   [TITLE: text]            [THUMBNAIL: text]
//   [CAST: Name = description]    [PLACE: Name = description]
//   # Chapter title
//   [IMG: visual prompt, may mention @Name and @Place]   <- starts a new scene
//   plain line                -> narration
//   @Name: spoken line        -> dialogue
//
// Scene splitting rules:
//   1. Every [IMG:] line starts a new scene (if the current scene has any content).
//   2. A "# Chapter" line closes the current scene and sets the chapter for following scenes.
//   3. Narration/dialogue lines before any [IMG:] form an implicit scene with an empty imgPrompt.
//   4. Blank lines never split scenes.
// Narration lines of one scene are joined with a single space. Dialogue keeps its own list
// (its order relative to narration within the scene is not preserved).
import type { Diagnostic, DialogueLine, Entity, Fix, ParsedScript, Scene } from './types';
import { countWords, estimateDurationSec, finalizeScenes, slugify } from './text';
import type { RawScene } from './text';

const KNOWN_TAGS = ['TITLE', 'THUMBNAIL', 'CAST', 'PLACE', 'IMG'] as const;
type TagName = (typeof KNOWN_TAGS)[number];

export type Token =
  | { t: 'chapter'; line: number; text: string }
  | { t: 'img'; line: number; text: string }
  | { t: 'narr'; line: number; text: string }
  | { t: 'dlg'; line: number; speaker: string; text: string };

export interface SceneContentLine {
  line: number;
  words: number;
}

export interface SceneDetail {
  /** Line of the [IMG:] tag that opened the scene, 0 if implicit. */
  imgLine: number;
  /** Spoken content lines (narration + dialogue) with word counts. */
  content: SceneContentLine[];
}

export interface Analysis {
  parsed: ParsedScript;
  details: SceneDetail[];
  lines: string[];
  tokens: Token[];
}

type RawSceneX = RawScene & SceneDetail;

export function splitLines(text: string): string[] {
  return String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/);
}

function emptyParsed(): ParsedScript {
  return {
    title: '',
    thumbnail: '',
    cast: [],
    places: [],
    scenes: [],
    diagnostics: [],
    wordCount: 0,
    totalDurationSec: 0,
  };
}

/** Parse a script. Never throws. */
export function parseScript(text: unknown): ParsedScript {
  return analyze(text).parsed;
}

/** Like parseScript but also returns per-scene detail used by the Script Doctor. Never throws. */
export function analyze(text: unknown): Analysis {
  let source = '';
  try {
    source = typeof text === 'string' ? text : text == null ? '' : String(text);
  } catch {
    source = '';
  }
  const lines = splitLines(source);
  try {
    return analyzeLines(lines);
  } catch (err) {
    const parsed = emptyParsed();
    parsed.diagnostics.push({
      line: 0,
      severity: 'error',
      code: 'malformed-tag',
      message: 'internal-parser-error',
      detail: err instanceof Error ? err.message : 'unknown',
    });
    return { parsed, details: [], lines, tokens: [] };
  }
}

function tagFix(name: TagName, body: string): Fix {
  return { id: 'rewrite-tag', label: `Rewrite as [${name}: ${body}]`, edits: [] };
}

function analyzeLines(lines: string[]): Analysis {
  const diagnostics: Diagnostic[] = [];
  const cast: Entity[] = [];
  const places: Entity[] = [];
  const tokens: Token[] = [];
  let title = '';
  let thumbnail = '';
  let haveTitle = false;
  let haveThumb = false;

  // ---------- pass 1: tokenize ----------
  lines.forEach((rawLine, i) => {
    const line = i + 1;
    const t = rawLine.trim();
    if (!t) return;

    if (t.startsWith('#')) {
      const text = t.replace(/^#+\s*/, '').trim();
      if (!text) {
        diagnostics.push({ line, severity: 'warning', code: 'malformed-tag', message: 'empty-chapter', detail: '#' });
      }
      tokens.push({ t: 'chapter', line, text });
      return;
    }

    if (t.startsWith('[')) {
      const m = /^\[\s*([A-Za-z]+)\s*(:)?\s*/.exec(t);
      const key = m ? (m[1].toUpperCase() as TagName) : null;
      if (!m || !key || !(KNOWN_TAGS as readonly string[]).includes(key)) {
        diagnostics.push({
          line,
          severity: 'warning',
          code: 'unknown-tag',
          message: 'unknown-tag',
          detail: t.length > 40 ? `${t.slice(0, 40)}…` : t,
        });
        return;
      }
      const rest = t.slice(m[0].length);
      const close = rest.indexOf(']');
      const body = (close === -1 ? rest : rest.slice(0, close)).trim();
      const trailing = close === -1 ? '' : rest.slice(close + 1).trim();
      const hasColon = Boolean(m[2]);

      if (close === -1 || !hasColon) {
        const fixed = `[${key}: ${body}]`;
        const fix: Fix = {
          id: 'rewrite-tag',
          params: { tag: key, body },
          label: tagFix(key, body).label,
          edits: [{ type: 'replaceLine', line, text: fixed }],
        };
        diagnostics.push({
          line,
          severity: 'warning',
          code: 'malformed-tag',
          message: close === -1 ? 'missing-closing-bracket' : 'missing-colon',
          detail: key,
          fixes: [fix],
        });
      }
      if (trailing) {
        diagnostics.push({
          line,
          severity: 'warning',
          code: 'trailing-text',
          message: 'trailing-text-after-tag',
          detail: key,
          fixes: [
            {
              id: 'move-trailing',
              label: 'Move the text after the tag onto its own line',
              edits: [{ type: 'replaceLine', line, text: `[${key}: ${body}]\n${trailing}` }],
            },
          ],
        });
        // keep the trailing text as narration so nothing is silently lost
      }

      handleTag(key, body, line);
      if (trailing) tokens.push({ t: 'narr', line, text: trailing });
      return;
    }

    if (t.startsWith('@')) {
      const colon = t.search(/[:：]/);
      if (colon > 1) {
        const speaker = t.slice(1, colon).trim();
        if (
          speaker.length > 0 &&
          speaker.length <= 40 &&
          speaker.split(/\s+/).length <= 4 &&
          /^[\p{L}\p{N}_][\p{L}\p{N}_'’. -]*$/u.test(speaker)
        ) {
          const text = t.slice(colon + 1).trim();
          if (!text) {
            diagnostics.push({
              line,
              severity: 'warning',
              code: 'empty-dialogue',
              message: 'empty-dialogue',
              detail: speaker,
            });
            return;
          }
          tokens.push({ t: 'dlg', line, speaker, text });
          return;
        }
      }
    }

    tokens.push({ t: 'narr', line, text: t });
  });

  function handleTag(key: TagName, body: string, line: number): void {
    switch (key) {
      case 'TITLE':
      case 'THUMBNAIL': {
        if (!body) {
          diagnostics.push({ line, severity: 'warning', code: 'malformed-tag', message: 'empty-tag', detail: key });
          return;
        }
        const seen = key === 'TITLE' ? haveTitle : haveThumb;
        if (seen) {
          diagnostics.push({
            line,
            severity: 'warning',
            code: 'duplicate-tag',
            message: 'duplicate-tag',
            detail: key,
            fixes: [
              { id: 'delete-duplicate', label: 'Delete this duplicate line', edits: [{ type: 'deleteLine', line }] },
            ],
          });
          return;
        }
        if (key === 'TITLE') {
          title = body;
          haveTitle = true;
        } else {
          thumbnail = body;
          haveThumb = true;
        }
        return;
      }
      case 'CAST':
      case 'PLACE': {
        const eq = body.indexOf('=');
        const name = (eq === -1 ? body : body.slice(0, eq)).trim().replace(/^@+/, '').trim();
        const description = eq === -1 ? '' : body.slice(eq + 1).trim();
        if (!name) {
          diagnostics.push({ line, severity: 'warning', code: 'malformed-tag', message: 'missing-name', detail: key });
          return;
        }
        const list = key === 'CAST' ? cast : places;
        if (list.some((e) => e.name.toLowerCase() === name.toLowerCase())) {
          diagnostics.push({
            line,
            severity: 'warning',
            code: 'duplicate-entity',
            message: 'duplicate-entity',
            detail: name,
            fixes: [
              { id: 'delete-duplicate', label: 'Delete this duplicate line', edits: [{ type: 'deleteLine', line }] },
            ],
          });
          return;
        }
        list.push({ id: uniqueId(slugify(name), list), name, description, line });
        return;
      }
      case 'IMG': {
        if (!body) {
          diagnostics.push({ line, severity: 'warning', code: 'malformed-tag', message: 'empty-tag', detail: key });
        }
        tokens.push({ t: 'img', line, text: body });
        return;
      }
    }
  }

  // ---------- pass 2: assemble scenes ----------
  const raws: RawSceneX[] = [];
  let chapter = '';
  let cur: RawSceneX | null = null;

  const hasContent = (s: RawSceneX): boolean => Boolean(s.imgPrompt || s.narration || s.dialogue.length);
  const open = (line: number): RawSceneX => ({
    chapter,
    narration: '',
    imgPrompt: '',
    dialogue: [],
    startLine: line,
    endLine: line,
    imgLine: 0,
    content: [],
  });
  const close = (): void => {
    if (cur && hasContent(cur)) raws.push(cur);
    cur = null;
  };

  for (const tok of tokens) {
    switch (tok.t) {
      case 'chapter':
        close();
        chapter = tok.text;
        break;
      case 'img':
        close();
        cur = open(tok.line);
        cur.imgPrompt = tok.text;
        cur.imgLine = tok.line;
        break;
      case 'narr': {
        if (!cur) cur = open(tok.line);
        cur.narration = cur.narration ? `${cur.narration} ${tok.text}` : tok.text;
        cur.endLine = tok.line;
        cur.content.push({ line: tok.line, words: countWords(tok.text) });
        break;
      }
      case 'dlg': {
        if (!cur) cur = open(tok.line);
        const d: DialogueLine = { speakerId: null, speaker: tok.speaker, text: tok.text, line: tok.line };
        cur.dialogue.push(d);
        cur.endLine = tok.line;
        cur.content.push({ line: tok.line, words: countWords(tok.text) });
        break;
      }
    }
  }
  close();

  const ctx = { cast, places };
  const scenes: Scene[] = finalizeScenes(raws, ctx);
  const wordCount = scenes.reduce(
    (n, s) => n + countWords(s.narration) + s.dialogue.reduce((m, d) => m + countWords(d.text), 0),
    0,
  );
  const parsed: ParsedScript = {
    title,
    thumbnail,
    cast,
    places,
    scenes,
    diagnostics: diagnostics.sort((a, b) => a.line - b.line),
    wordCount,
    totalDurationSec: estimateDurationSec(wordCount),
  };
  return {
    parsed,
    details: raws.map((r) => ({ imgLine: r.imgLine, content: r.content })),
    lines,
    tokens,
  };
}

function uniqueId(base: string, existing: Entity[]): string {
  let id = base;
  let n = 2;
  while (existing.some((e) => e.id === id)) id = `${base}-${n++}`;
  return id;
}
