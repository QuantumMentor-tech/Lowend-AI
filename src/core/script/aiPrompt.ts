// Builds the "Copy AI prompt" text: format specification + example, so a user can ask
// ChatGPT / Claude to write a script in this app's DSL. The text is intentionally English.
import { getPreset } from './presets';
import type { Mode, PresetId } from './presets';

export type PromptVariant = 'single' | 'season';

export interface PromptOptions {
  variant: PromptVariant;
  mode?: Mode;
  presetId?: PresetId;
  topic?: string;
}

const FORMAT_SPEC = `FORMAT RULES (follow exactly, one construct per line):
[TITLE: the video title]
[THUMBNAIL: short text for the thumbnail]
[CAST: Name = one-line visual description of the character, same every time]
[PLACE: Name = one-line visual description of the place]
# Chapter title
[IMG: a visual for the scene; mention characters and places with @Name]
Plain lines are narration (spoken by the narrator).
@Name: a line of spoken dialogue by a cast member.

Rules:
- Every [IMG: ...] line starts a new scene. Put the narration and dialogue for that scene on the lines below it.
- Use @Name exactly as written in [CAST] / [PLACE]. Never invent a name that is not declared.
- Describe each cast member and place in [CAST] / [PLACE] with concrete looks (age, hair, clothes, colors, materials) so images stay consistent.
- Keep each scene to at most 60 spoken words (narration + dialogue), about 25 seconds.
- Do not use markdown, bullets, bold, or any extra commentary. Output only the script.`;

const SINGLE_EXAMPLE = `EXAMPLE:
[TITLE: The Lantern Keeper]
[THUMBNAIL: A glowing lantern in the fog]
[CAST: Mara = a calm woman in her 60s with a long grey braid and a yellow raincoat]
[CAST: Finn = a curious 9-year-old boy with red boots and messy brown hair]
[PLACE: Lighthouse = a tall white stone lighthouse on a cliff at dusk]

# Chapter 1: The Storm
[IMG: Wide shot of @Lighthouse under dark clouds, @Mara climbing the stairs with a lantern]
Every evening, Mara climbed the long spiral stairs to light the lamp.
@Mara: Another night, another storm.
[IMG: Close up of @Finn at the lighthouse door, rain on his coat]
Far below, a small boy knocked on the heavy door.
@Finn: Please, can I wait inside?`;

const SEASON_BIBLE_EXAMPLE = `EXAMPLE OF BLOCK 1 (season bible):
[CAST: Mara = a calm woman in her 60s with a long grey braid and a yellow raincoat]
[CAST: Finn = a curious 9-year-old boy with red boots and messy brown hair]
[PLACE: Lighthouse = a tall white stone lighthouse on a cliff at dusk]
[PLACE: Harbor = a small fishing harbor with blue wooden boats]`;

const SEASON_EPISODE_EXAMPLE = `EXAMPLE OF BLOCK 2 (episode script, uses only names from Block 1):
[TITLE: The Lantern Keeper, Episode 1]
[THUMBNAIL: A glowing lantern in the fog]

# Chapter 1: The Storm
[IMG: Wide shot of @Lighthouse under dark clouds, @Mara climbing the stairs with a lantern]
Every evening, Mara climbed the long spiral stairs to light the lamp.
@Mara: Another night, another storm.
[IMG: Close up of @Finn at the lighthouse door, rain on his coat]
Far below, a small boy knocked on the heavy door.
@Finn: Please, can I wait inside?`;

export function buildAiPrompt(opts: PromptOptions): string {
  const preset = getPreset(opts.presetId ?? 'story');
  const topic = (opts.topic ?? '').trim();
  const words = preset.targetMinutes * 150;
  const lines: string[] = [];

  lines.push(
    opts.variant === 'season'
      ? 'You are a scriptwriter for a video series with a persistent cast. Write in the exact script format below.'
      : 'You are a scriptwriter for a narrated video. Write one script in the exact script format below.',
  );
  lines.push('');
  lines.push(`STYLE: ${preset.promptHint}`);
  lines.push(
    `TARGET LENGTH: about ${preset.targetMinutes} minute(s), roughly ${words} spoken words (150 words per minute).`,
  );
  lines.push(`VIDEO SHAPE: ${preset.aspect === '9:16' ? 'vertical 9:16' : 'horizontal 16:9'}.`);
  if (opts.mode === 'rhyme') {
    lines.push(
      'KIDS RHYME: write in simple rhyming couplets for young children, with repeated catchy lines. Each [IMG] scene is one short verse.',
    );
  }
  lines.push(`TOPIC: ${topic || '[describe your idea here]'}`);
  lines.push('');
  lines.push(FORMAT_SPEC);
  lines.push('');

  if (opts.variant === 'season') {
    lines.push('OUTPUT TWO BLOCKS, in this order, each in its own plain-text code block:');
    lines.push(
      'BLOCK 1 - season bible: only [CAST: ...] and [PLACE: ...] lines for every recurring character and place.',
    );
    lines.push(
      'BLOCK 2 - the episode script: [TITLE], [THUMBNAIL], chapters, [IMG] lines, narration and dialogue. Do not repeat the [CAST]/[PLACE] lines in Block 2.',
    );
    lines.push('');
    lines.push(SEASON_BIBLE_EXAMPLE);
    lines.push('');
    lines.push(SEASON_EPISODE_EXAMPLE);
  } else {
    lines.push(SINGLE_EXAMPLE);
  }
  return lines.join('\n');
}
