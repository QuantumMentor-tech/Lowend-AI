// Video type presets and creation modes. Display labels live in the i18n files (keyed by id);
// `promptHint` is English instruction text sent to an external AI chat, not UI copy.

export type Mode = 'single' | 'season' | 'rhyme' | 'short_film' | 'micro_drama';
export type PresetId = 'sleep' | 'story' | 'horror' | 'vertical';

export interface Preset {
  id: PresetId;
  aspect: '16:9' | '9:16';
  targetMinutes: number;
  promptHint: string;
}

export const MODES: Mode[] = ['single', 'season', 'rhyme', 'short_film', 'micro_drama'];

export const PRESETS: Preset[] = [
  {
    id: 'sleep',
    aspect: '16:9',
    targetMinutes: 10,
    promptHint:
      'Sleep / bedtime: very calm, slow and soothing. No sudden events or loud moments, gentle repetition, soft imagery, and an ending that winds down quietly.',
  },
  {
    id: 'story',
    aspect: '16:9',
    targetMinutes: 8,
    promptHint: 'Short story: a clear beginning, middle and end, one main character arc, vivid but simple language.',
  },
  {
    id: 'horror',
    aspect: '16:9',
    targetMinutes: 8,
    promptHint:
      'Horror / mystery: slow-burn tension, atmospheric detail, small unsettling clues, and a final reveal or twist. Avoid graphic gore.',
  },
  {
    id: 'vertical',
    aspect: '9:16',
    targetMinutes: 1,
    promptHint:
      'Vertical short: a strong hook in the first sentence, fast pacing, very short scenes of about 5 to 10 seconds, punchy lines, and a clear payoff at the end.',
  },
];

export function getPreset(id: string): Preset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[1];
}
