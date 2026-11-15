// Script Doctor: semantic checks on top of the parser, with one-click fixes where safe.
// A "fix" is a list of line edits against the original text; applyFix() returns new text.
// Safe fixes only add lines, rewrite a malformed tag, or delete an obvious duplicate/empty line.
import { analyze, splitLines } from './parser';
import type { Analysis } from './parser';
import { levenshtein, findMentions } from './text';
import { MAX_SCENE_SEC } from './types';
import type { Diagnostic, Fix, LineEdit, ParsedScript } from './types';

export interface DoctorResult {
  parsed: ParsedScript;
  diagnostics: Diagnostic[];
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Run parser + doctor. Never throws. */
export function runDoctor(text: unknown): DoctorResult {
  const a = analyze(text);
  let extra: Diagnostic[] = [];
  try {
    extra = doctorChecks(a);
  } catch {
    extra = [];
  }
  const diagnostics = [...a.parsed.diagnostics, ...extra].sort(
    (x, y) => x.line - y.line || SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity],
  );
  return { parsed: a.parsed, diagnostics };
}

function doctorChecks(a: Analysis): Diagnostic[] {
  const { parsed, details, tokens, lines } = a;
  const out: Diagnostic[] = [];
  const ctx = { cast: parsed.cast, places: parsed.places };

  if (!parsed.title) {
    out.push({ line: 0, severity: 'info', code: 'missing-title', message: 'missing-title' });
  }

  for (const c of parsed.cast) {
    if (!c.description) {
      out.push({
        line: c.line,
        severity: 'warning',
        code: 'missing-cast-description',
        message: 'missing-cast-description',
        detail: c.name,
      });
    }
  }
  for (const p of parsed.places) {
    if (!p.description) {
      out.push({
        line: p.line,
        severity: 'warning',
        code: 'missing-place-description',
        message: 'missing-place-description',
        detail: p.name,
      });
    }
  }

  // Unknown @names (one diagnostic per line + name)
  const seen = new Set<string>();
  const knownNames = [...parsed.cast.map((c) => c.name), ...parsed.places.map((p) => p.name)];
  for (const tok of tokens) {
    if (tok.t === 'chapter') continue;
    const found: { raw: string; isSpeaker: boolean }[] = [];
    if (tok.t === 'dlg') {
      const known = parsed.cast.some((c) => c.name.toLowerCase() === tok.speaker.toLowerCase());
      if (!known) found.push({ raw: tok.speaker, isSpeaker: true });
    }
    const body = tok.text;
    for (const m of findMentions(body, ctx)) {
      if (!m.entity) found.push({ raw: m.raw, isSpeaker: false });
    }
    for (const f of found) {
      const key = `${tok.line}|${f.raw.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const fixes: Fix[] = [];
      const near = closest(f.raw, knownNames);
      const srcLine = lines[tok.line - 1] ?? '';
      if (near) {
        const re = new RegExp(`@${escapeRegExp(f.raw)}(?![\\p{L}\\p{N}_])`, 'gu');
        if (re.test(srcLine)) {
          re.lastIndex = 0;
          fixes.push({
            id: 'change-name',
            params: { from: f.raw, to: near },
            label: `Change @${f.raw} to @${near}`,
            edits: [{ type: 'replaceLine', line: tok.line, text: srcLine.replace(re, `@${near}`) }],
          });
        }
      }
      fixes.push({
        id: 'add-cast',
        params: { name: f.raw },
        label: `Add [CAST: ${f.raw} = ] at the top`,
        edits: [{ type: 'insertBefore', line: 1, text: `[CAST: ${f.raw} = ]` }],
      });
      if (!f.isSpeaker) {
        fixes.push({
          id: 'add-place',
          params: { name: f.raw },
          label: `Add [PLACE: ${f.raw} = ] at the top`,
          edits: [{ type: 'insertBefore', line: 1, text: `[PLACE: ${f.raw} = ]` }],
        });
      }
      out.push({
        line: tok.line,
        severity: 'warning',
        code: 'unknown-name',
        message: 'unknown-name',
        detail: f.raw,
        fixes,
      });
    }
  }

  // Per-scene checks
  parsed.scenes.forEach((s, i) => {
    const d = details[i];
    const line = d && d.imgLine > 0 ? d.imgLine : s.startLine;
    const hasVoice = s.narration.trim() !== '' || s.dialogue.length > 0;

    if (!hasVoice) {
      const fixes: Fix[] = [];
      if (d && d.imgLine > 0) {
        fixes.push({
          id: 'remove-empty-scene',
          label: 'Remove this empty scene (delete its [IMG] line)',
          edits: [{ type: 'deleteLine', line: d.imgLine }],
        });
      }
      out.push({
        line,
        severity: 'warning',
        code: 'empty-narration',
        message: 'empty-narration',
        detail: String(s.idx + 1),
        fixes,
      });
    }
    if (hasVoice && !s.imgPrompt.trim()) {
      out.push({ line, severity: 'info', code: 'missing-img', message: 'missing-img', detail: String(s.idx + 1) });
    }
    if (s.estDurationSec > MAX_SCENE_SEC) {
      const fixes: Fix[] = [];
      const fix = splitFix(s.imgPrompt, d?.content ?? []);
      if (fix) fixes.push(fix);
      out.push({
        line,
        severity: 'warning',
        code: 'scene-too-long',
        message: 'scene-too-long',
        detail: `${s.idx + 1}|${s.estDurationSec}`,
        fixes,
      });
    }
  });

  return out;
}

function closest(raw: string, names: string[]): string | null {
  const r = raw.toLowerCase();
  let best: string | null = null;
  let bestD = Infinity;
  for (const n of names) {
    const d = levenshtein(r, n.toLowerCase());
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  const limit = Math.max(1, Math.floor(r.length / 4));
  return best !== null && bestD <= limit && r.length >= 3 ? best : null;
}

/** Insert a duplicate [IMG: same prompt] before the content line nearest the middle by word count. */
function splitFix(imgPrompt: string, content: { line: number; words: number }[]): Fix | null {
  if (!imgPrompt.trim() || content.length < 2) return null;
  const total = content.reduce((n, c) => n + c.words, 0);
  let acc = 0;
  let bestIdx = -1;
  let bestDiff = Infinity;
  for (let b = 1; b < content.length; b++) {
    acc += content[b - 1].words;
    const diff = Math.abs(acc - total / 2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = b;
    }
  }
  if (bestIdx < 0) return null;
  return {
    id: 'split-scene',
    label: 'Split into two scenes (repeat the [IMG] before the middle line)',
    edits: [{ type: 'insertBefore', line: content[bestIdx].line, text: `[IMG: ${imgPrompt}]` }],
  };
}

/** Apply line edits (expressed against the original text) and return the new text. Never throws. */
export function applyEdits(text: string, edits: LineEdit[]): string {
  const lines = splitLines(text);
  const before = new Map<number, string[]>();
  const repl = new Map<number, string | null>();
  const tail: string[] = [];
  for (const e of edits) {
    switch (e.type) {
      case 'insertBefore':
        before.set(e.line, [...(before.get(e.line) ?? []), e.text]);
        break;
      case 'replaceLine':
        repl.set(e.line, e.text);
        break;
      case 'deleteLine':
        repl.set(e.line, null);
        break;
      case 'append':
        tail.push(e.text);
        break;
    }
  }
  const out: string[] = [];
  lines.forEach((l, i) => {
    const n = i + 1;
    const b = before.get(n);
    if (b) out.push(...b);
    if (repl.has(n)) {
      const r = repl.get(n);
      if (r !== null && r !== undefined) out.push(r);
    } else {
      out.push(l);
    }
  });
  out.push(...tail);
  return out.join('\n');
}

export function applyFix(text: string, fix: Fix): string {
  return applyEdits(text, fix.edits);
}
