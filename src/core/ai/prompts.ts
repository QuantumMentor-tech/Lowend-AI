// System prompts and message builders for the AI features. The format rules are
// the contract between the LLM and our parser, so they are spelled out here.
import { getPreset, type Mode, type PresetId } from '../script';
import type { LLMMessage } from '../providers/types';

export const SCRIPT_FORMAT_RULES = `FORMAT (one construct per line, exactly as written):
[TITLE: the video title]
[THUMBNAIL: short text for the thumbnail]
[CAST: Name = one-line visual description, always the same for that character]
[PLACE: Name = one-line visual description of the place]
# Chapter title
[IMG: visual description of the scene; mention characters and places as @Name]
A plain line is narration spoken by the narrator.
@Name: a spoken line by a cast member.

HARD RULES
- Output the script only. No markdown, no code fences, no commentary, no explanations.
- Every @Name used anywhere must be declared in a [CAST: ...] line. Never invent a name that is not declared.
- Every [IMG: ...] line starts a new scene; put that scene's narration and dialogue below it.
- Keep each scene at most 60 spoken words (about 25 seconds).
- Include [TITLE] and [THUMBNAIL] once each, at the very top.
- Use "# Chapter N: Title" to start a chapter every 3 to 5 scenes.`;

export interface ScriptWriterPromptInput {
  topic: string;
  minutes: number;
  tone: string;
  facts: 'facts' | 'fiction';
  presetId?: PresetId;
  mode?: Mode;
}

function toneLabel(tone: string): string {
  return tone ? tone.replace(/-/g, ' ') : 'warm and clear';
}

export function buildScriptWriterMessages(input: ScriptWriterPromptInput): LLMMessage[] {
  const minutes = Math.max(0.5, Math.min(60, Number(input.minutes) || 5));
  const words = Math.round(minutes * 150);
  const preset = getPreset(input.presetId ?? 'story');
  const facts =
    input.facts === 'facts'
      ? 'Ground the script in verifiable, widely known facts. Do not invent statistics, quotes, dates or sources. If unsure, keep it general rather than inventing details.'
      : 'This is fiction. Invent characters, events and details freely, but stay internally consistent.';
  const mode =
    input.mode === 'rhyme'
      ? 'Write for young children in simple rhyming couplets with a repeated line.'
      : input.mode === 'season'
        ? 'This is one episode of a series: reuse the same cast and places in every episode.'
        : 'This is a single, self-contained video.';

  const system = [
    'You are the built-in script writer of the Lowend AI Video app.',
    "You write complete, production-ready video scripts in the app's own script format.",
    '',
    SCRIPT_FORMAT_RULES,
  ].join('\n');

  const user = [
    `Topic: ${input.topic.trim() || 'a quiet, calming story'}`,
    `Length: about ${minutes} minute(s), roughly ${words} spoken words (150 words per minute).`,
    `Tone: ${toneLabel(input.tone)}.`,
    `Style: ${preset.promptHint}`,
    `Mode: ${mode}`,
    `Fact mode: ${facts}`,
    '',
    'Write the script now, following the format exactly.',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export interface ScriptProblem {
  line: number;
  code: string;
  message: string;
  detail?: string;
}

export function buildRepairMessages(script: string, problems: ScriptProblem[]): LLMMessage[] {
  const system = [
    'You repair video scripts so they pass a strict format linter.',
    'Return the complete corrected script and nothing else. Keep every valid line unchanged.',
    '',
    SCRIPT_FORMAT_RULES,
  ].join('\n');

  const list = problems
    .slice(0, 25)
    .map((p) => `- line ${p.line || '(whole script)'}: [${p.code}] ${p.message}${p.detail ? ` (${p.detail})` : ''}`)
    .join('\n');

  const user = [
    'The script below has these problems:',
    list,
    '',
    'SCRIPT:',
    script,
    '',
    'Return the full corrected script in the same format. No commentary.',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function buildHookMessages(script: string): LLMMessage[] {
  const system = [
    'You are a hook doctor for short and long-form video.',
    'Judge how well the first ~15 seconds stop a viewer from scrolling.',
    'Answer with a single JSON object and nothing else, matching exactly:',
    '{"score": <integer 0-100>, "verdict": "<one sentence>", "issues": ["<short issue>", ...], "hooks": [{"text": "<an alternative opening line>", "why": "<why it works>"}]}',
    'Give between 2 and 3 hooks. Each hook must be a single spoken line in the same language as the script.',
  ].join('\n');

  const excerpt = script.split('\n').slice(0, 24).join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: `Script opening:\n${excerpt}` },
  ];
}

export function buildImproveMessages(script: string, instructions: string): LLMMessage[] {
  const system = [
    "You improve an existing video script written in the app's script format.",
    'Return the complete improved script and nothing else: same format, same language, same cast and places where possible.',
    'Improve pacing, imagery, clarity and spoken rhythm. Do not add commentary or markdown.',
    '',
    SCRIPT_FORMAT_RULES,
  ].join('\n');

  const user = [
    instructions.trim() ? `Extra instructions: ${instructions.trim()}` : 'Keep the same story and length.',
    '',
    'SCRIPT:',
    script,
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}
