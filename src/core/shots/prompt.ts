// Prompt + request for the Auto Director. The model only picks from the fixed
// vocabularies, so an answer can never invent a lens the renderer cannot use.
import type { LLMMessage, LLMRequest } from '../providers/types';
import type { DirectorSceneInput } from '../../shared/shots';
import { SHOT_ANGLES, SHOT_LENSES, SHOT_LIGHTS, SHOT_MOTIONS, SHOT_SIZES } from '../../shared/shots';

export const DIRECTOR_BATCH_SIZE = 12;

function sceneBlock(scene: DirectorSceneInput): string {
  const lines = [
    'scene ' + scene.idx + ':',
    '  chapter: ' + (scene.chapter || '(none)'),
    '  narration: ' + (scene.narration || '(none)'),
  ];
  if (scene.dialogue.length) {
    lines.push('  dialogue: ' + scene.dialogue.map((line) => line.speaker + ': ' + line.text).join(' | '));
  }
  if (scene.imgPrompt) lines.push('  picture: ' + scene.imgPrompt);
  if (typeof scene.durationSec === 'number' && scene.durationSec > 0) {
    lines.push('  duration: ' + scene.durationSec.toFixed(1) + 's');
  }
  return lines.join('\n');
}

export function buildDirectorMessages(input: { scenes: DirectorSceneInput[]; style?: string }): LLMMessage[] {
  const system = [
    'You are a cinematographer choosing one shot per scene for a narrated video.',
    'Answer with a single JSON object and nothing else, shaped exactly like:',
    '{"shots":[{"scene":<scene number>,"size":"<size>","angle":"<angle>","lens":"<lens>","light":"<light>","motion":"<motion>","reason":"<8 words max>"}]}',
    '',
    'Allowed values (use nothing else):',
    'size: ' + SHOT_SIZES.join(', '),
    'angle: ' + SHOT_ANGLES.join(', '),
    'lens: ' + SHOT_LENSES.join(', '),
    'light: ' + SHOT_LIGHTS.join(', '),
    'motion: ' + SHOT_MOTIONS.join(', '),
    '',
    'Rules',
    '- Return one entry for every scene number you were given, in order.',
    '- Vary the shots: never repeat the same size three times in a row.',
    '- Match the lens to the size: 14–24mm for wide, 35–50mm for medium, 85–135mm for close-ups.',
    '- Keep the reason to a short phrase; it is shown to the user.',
  ].join('\n');

  const user = [
    input.style ? 'Direction for the whole video: ' + input.style : 'Direction: natural, cinematic, story-led.',
    '',
    'Scenes:',
    ...input.scenes.map(sceneBlock),
    '',
    'Return the JSON object now.',
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function directorRequest(input: { scenes: DirectorSceneInput[]; style?: string }): LLMRequest {
  return {
    kind: 'llm',
    messages: buildDirectorMessages(input),
    temperature: 0.5,
    // One short entry per scene; ~90 tokens is generous and keeps the call cheap.
    maxOutputTokens: Math.min(4000, 120 + input.scenes.length * 90),
    json: true,
  };
}
