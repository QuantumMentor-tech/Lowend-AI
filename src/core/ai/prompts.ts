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
  storyConstraint?: string;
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
    ...(input.storyConstraint?.trim() ? [`Story requirements to preserve: ${input.storyConstraint.trim()}`] : []),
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

export interface RhymeWriterPromptInput {
  topic: string;
  minutes: number;
  tone: string;
  /** Lines the picture plan will group; the writer is told to keep stanzas even. */
  linesPerPicture: number;
}

/**
 * A rhyme is written as plain lyrics, not as the app script: the format planner
 * turns lines into picture beats, so structure belongs to the planner.
 */
export function buildRhymeWriterMessages(input: RhymeWriterPromptInput): LLMMessage[] {
  const minutes = Math.max(0.5, Math.min(10, Number(input.minutes) || 1));
  const lines = Math.max(4, Math.round((minutes * 60) / 3));
  const per = Math.max(1, Math.min(4, Number(input.linesPerPicture) || 2));
  const system = [
    'You write lyrics for a children’s rhyme video.',
    'Answer with the lyrics only: no title, no headings, no commentary, no markdown.',
    '',
    'RULES',
    '- One line per sung line. A blank line starts a new verse.',
    '- Use simple rhymes and a repeated refrain the child can join in with.',
    '- Keep every line under 12 words so it fits on screen.',
    '- Use concrete images a picture can show (an animal, a colour, an action).',
    '- Never write "[Verse]", "(Chorus)" or any section label.',
    `- Group lines in verses of ${per} so each verse becomes one picture.`,
  ].join('\n');
  const user = [
    `Topic: ${input.topic.trim() || 'a small friendly animal'}`,
    `Length: about ${minutes} minute(s), roughly ${lines} lines.`,
    `Tone: ${toneLabel(input.tone)}.`,
    '',
    'Write the lyrics now.',
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export interface ExplainerWriterPromptInput {
  topic: string;
  minutes: number;
  tone: string;
  /** stick | doodle | whiteboard, used to keep the wording visual. */
  style: string;
}

/**
 * A doodle explainer is written in the app script format, so the parser, the
 * Doctor and the picture planner all apply unchanged. The only extra rule is
 * that each scene must be one drawable idea.
 */
export function buildExplainerWriterMessages(input: ExplainerWriterPromptInput): LLMMessage[] {
  const minutes = Math.max(0.5, Math.min(20, Number(input.minutes) || 3));
  const words = Math.round(minutes * 150);
  const system = [
    'You write scripts for a simple doodle/sketch explainer video.',
    "Write in the app's own script format so the parser can read it.",
    '',
    SCRIPT_FORMAT_RULES,
    '',
    'EXPLAINER RULES',
    '- One idea per scene: a scene that needs two drawings is two scenes.',
    '- Every [IMG:] describes one literal, drawable frame; no metaphor, no collage.',
    '- Keep scenes short (two or three spoken sentences) so a picture lands every ~2 seconds.',
    '- Explain in a clear order: what it is, how it works, why it matters.',
    '- Do not write on-screen card text; the app draws it.',
    `- The drawings are ${input.style || 'doodle'} style: describe simple shapes and icons.`,
  ].join('\n');
  const user = [
    `Topic: ${input.topic.trim() || 'how something works'}`,
    `Length: about ${minutes} minute(s), roughly ${words} spoken words.`,
    `Tone: ${toneLabel(input.tone)}.`,
    '',
    'Write the script now, following the format exactly.',
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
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
