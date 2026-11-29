// Deterministic hook analysis. No key, no network, no randomness: the same
// script always scores the same, so the number can be trusted while writing and
// the trailer generator can reuse it to choose its opening beat.
import type { HookAnalysis, HookSignal } from '../../shared/hooks';
import { HOOK_WINDOW_SEC } from '../../shared/hooks';
import { parseScript } from '../script';

/** Spoken words per second used to size the opening window. */
const WORDS_PER_SEC = 2.5;

interface SignalRule {
  id: string;
  weight: number;
  positive: boolean;
  labelKey: string;
  test(text: string, ctx: { title: string; firstSentence: string }): string | null;
}

/**
 * Ordered strongest first. Every rule that fires contributes, so a script with
 * several good signals outranks one lucky phrase. Weights are small integers so
 * the final score is easy to reason about.
 */
const RULES: SignalRule[] = [
  {
    id: 'question',
    weight: 12,
    positive: true,
    labelKey: 'hooks.signal.question',
    test: (text) => {
      const m = /^[^.!?]*\?/.exec(text);
      return m ? m[0].trim().slice(0, 120) : null;
    },
  },
  {
    id: 'stakes',
    weight: 14,
    positive: true,
    labelKey: 'hooks.signal.stakes',
    test: (text) => {
      const m =
        /\b(never|always|nobody|nothing left|everything changed|last (time|night|chance)|only one|disappeared|vanished|died|secret|warning|don't|do not|stop)\b/i.exec(
          text,
        );
      return m ? m[0] : null;
    },
  },
  {
    id: 'curiosity',
    weight: 10,
    positive: true,
    labelKey: 'hooks.signal.curiosity',
    test: (text) => {
      const m = /\b(why|how|what if|what happened|the reason|nobody knows|turns out)\b/i.exec(text);
      return m ? m[0] : null;
    },
  },
  {
    id: 'second-person',
    weight: 8,
    positive: true,
    labelKey: 'hooks.signal.secondPerson',
    test: (text) => {
      const m = /\b(you|your|you're|you've)\b/i.exec(text);
      return m ? m[0] : null;
    },
  },
  {
    id: 'number',
    weight: 7,
    positive: true,
    labelKey: 'hooks.signal.number',
    test: (text) => {
      const m = /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/i.exec(text);
      return m ? m[0] : null;
    },
  },
  {
    id: 'sensory',
    weight: 6,
    positive: true,
    labelKey: 'hooks.signal.sensory',
    test: (text) => {
      const m =
        /\b(smell|sound|taste|cold|hot|blood|salt|smoke|silence|dark|light|lamp|door|window|rain|snow|fire|scream|whisper|footstep)\b/i.exec(
          text,
        );
      return m ? m[0] : null;
    },
  },
  {
    id: 'short-first-sentence',
    weight: 8,
    positive: true,
    labelKey: 'hooks.signal.shortSentence',
    test: (_text, ctx) => {
      const words = ctx.firstSentence.trim().split(/\s+/).filter(Boolean);
      if (words.length === 0 || words.length > 7) return null;
      return words.join(' ');
    },
  },
  {
    id: 'title-echo',
    weight: 5,
    positive: true,
    labelKey: 'hooks.signal.titleEcho',
    test: (text, ctx) => {
      const title = ctx.title.trim().toLowerCase();
      if (title.length < 4) return null;
      const words = title.split(/\s+/).filter((w) => w.length >= 4);
      const hit = words.find((word) => new RegExp('\\b' + escapeRegex(word) + '\\b', 'i').test(text));
      return hit ?? null;
    },
  },
  {
    id: 'weak-opener',
    weight: -16,
    positive: false,
    labelKey: 'hooks.signal.weakOpener',
    test: (text) => {
      const m =
        /^(once upon a time|in this video|today we|hello|hi everyone|welcome back|let's talk about|this is a story)/i.exec(
          text.trim(),
        );
      return m ? m[1] : null;
    },
  },
  {
    id: 'slow-setup',
    weight: -12,
    positive: false,
    labelKey: 'hooks.signal.slowSetup',
    test: (_text, ctx) => {
      const words = ctx.firstSentence.trim().split(/\s+/).filter(Boolean);
      if (words.length < 22) return null;
      return words.slice(0, 8).join(' ') + '…';
    },
  },
  {
    id: 'abstract-opener',
    weight: -8,
    positive: false,
    labelKey: 'hooks.signal.abstract',
    test: (text) => {
      const m = /^(there (is|are|was|were)|it is|it was|this is about|we will|i want to)\b/i.exec(text.trim());
      return m ? m[1] : null;
    },
  },
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The first spoken content of a script: narration plus dialogue, in order. */
export function openingText(script: string, maxWords: number): string {
  const lines = String(script ?? '')
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const spoken: string[] = [];
  let words = 0;
  for (const line of lines) {
    // Structural lines are not spoken.
    if (line.startsWith('[') || line.startsWith('#')) continue;
    const text = line.startsWith('@') ? line.replace(/^@[^:：]{1,40}[:：]\s*/, '') : line;
    if (!text.trim()) continue;
    spoken.push(text.trim());
    words += text.trim().split(/\s+/).filter(Boolean).length;
    if (words >= maxWords) break;
  }

  const joined = spoken.join(' ');
  const tokens = joined.split(/\s+/).filter(Boolean);
  return tokens.slice(0, Math.max(1, maxWords)).join(' ');
}

/** First sentence of a piece of text, for the pacing checks. */
export function firstSentence(text: string): string {
  const m = /^[^.!?]*[.!?]/.exec(text.trim());
  return (m ? m[0] : text).trim();
}

export function analyzeHook(input: { script: string; title?: string }): HookAnalysis {
  const parsed = parseScript(input.script);
  const maxWords = Math.max(8, Math.round(HOOK_WINDOW_SEC * WORDS_PER_SEC));
  const opening = openingText(input.script, maxWords);
  const title = (input.title ?? parsed.title ?? '').trim();
  const sentence = firstSentence(opening);

  const signals: HookSignal[] = [];
  for (const rule of RULES) {
    const evidence = rule.test(opening, { title, firstSentence: sentence });
    if (evidence === null) continue;
    signals.push({
      id: rule.id,
      weight: rule.weight,
      positive: rule.positive,
      evidence,
      labelKey: rule.labelKey,
    });
  }

  const delta = signals.reduce((sum, signal) => sum + signal.weight, 0);
  const score = Math.max(0, Math.min(100, Math.round(50 + delta * 1.4)));
  const verdict: HookAnalysis['verdict'] = score < 40 ? 'weak' : score < 70 ? 'ok' : 'strong';
  const openingSec = Math.round((opening.split(/\s+/).filter(Boolean).length / WORDS_PER_SEC) * 10) / 10;

  const advice: string[] = [];
  if (!opening.trim()) advice.push('There is no spoken opening yet: the hook cannot be judged.');
  if (signals.some((s) => s.id === 'weak-opener')) advice.push('Cut the warm-up phrase and start on the image.');
  if (signals.some((s) => s.id === 'slow-setup')) advice.push('The first sentence is long; make it one short line.');
  if (signals.some((s) => s.id === 'abstract-opener'))
    advice.push('Open on something concrete instead of a statement.');
  if (!signals.some((s) => s.positive)) advice.push('Add a question, a stake or one sharp sensory detail.');
  if (verdict === 'strong' && advice.length === 0) advice.push('This opening does its job; keep it.');

  return { score, verdict, opening, openingSec, signals, advice };
}
