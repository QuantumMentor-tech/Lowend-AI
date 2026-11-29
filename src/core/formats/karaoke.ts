// Karaoke timings for a rhyme. Real word timings need rendered narration and
// whisper; until that exists, the beats are timed deterministically from the
// word count so the captions still land on the right picture and the highlight
// moves at a believable pace. When measured timings do exist they win.
import type { TimedWord } from '../audio/srt';
import type { RhymeLine, RhymePlan } from '../../shared/formats';

/** Spoken words per second for a sung rhyme: slower than speech, on purpose. */
export const RHYME_WORDS_PER_SEC = 1.8;

/** A syllable-ish weight so short words do not get the same time as long ones. */
function weightOf(word: string): number {
  const letters = word.replace(/[^a-z0-9']/gi, '').length;
  return Math.max(1, Math.min(6, Math.round(letters / 2.4)));
}

/**
 * Absolute word timings for a plan, in the order the words are sung. Each beat
 * gets `beat.durationSec` split across its words by weight, so a long word holds
 * the highlight longer and the line never drifts off its picture.
 */
export function estimateRhymeWords(plan: Pick<RhymePlan, 'beats'>, startSec = 0): TimedWord[] {
  const words: TimedWord[] = [];
  let cursor = startSec;

  for (const beat of plan.beats) {
    const beatWords = beat.lines.flatMap((line) => line.text.split(/\s+/).filter(Boolean));
    if (beatWords.length === 0) continue;
    const totalWeight = beatWords.reduce((sum, word) => sum + weightOf(word), 0);
    const perWeight = beat.durationSec > 0 ? beat.durationSec / totalWeight : 1 / RHYME_WORDS_PER_SEC;

    for (const word of beatWords) {
      const duration = Math.max(0.08, weightOf(word) * perWeight);
      words.push({
        text: word,
        start: Math.round(cursor * 1000) / 1000,
        end: Math.round((cursor + duration) * 1000) / 1000,
      });
      cursor += duration;
    }
  }

  return words;
}

/**
 * Beat start times, so a picture can be placed on the exact second its lyric is
 * sung instead of on an even split.
 */
export function rhymeBeatStarts(plan: Pick<RhymePlan, 'beats'>, startSec = 0): number[] {
  const starts: number[] = [];
  let cursor = startSec;
  for (const beat of plan.beats) {
    starts.push(Math.round(cursor * 1000) / 1000);
    cursor += Math.max(0, beat.durationSec);
  }
  return starts;
}

/** Estimated length of one lyric line, used to size a beat before it is timed. */
export function lineDurationSec(line: RhymeLine): number {
  const words = line.text.split(/\s+/).filter(Boolean).length;
  return Math.round(Math.max(0.8, words / RHYME_WORDS_PER_SEC) * 100) / 100;
}

/**
 * Re-time a plan so every beat lasts as long as its lines need. The planners are
 * text-only, so this is where the picture length becomes concrete.
 */
export function applyRhymeTimings(plan: RhymePlan): RhymePlan {
  const beats = plan.beats.map((beat) => {
    const durationSec = beat.lines.reduce((sum, line) => sum + lineDurationSec(line), 0);
    return { ...beat, durationSec: Math.round(Math.max(0.8, durationSec) * 100) / 100 };
  });
  const estimatedSec = Math.round(beats.reduce((sum, beat) => sum + beat.durationSec, 0) * 100) / 100;
  return { ...plan, beats, estimatedSec };
}
