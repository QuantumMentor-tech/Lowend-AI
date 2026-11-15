// Deterministic "which voice fits this character" ranking. Runs offline, so the
// three suggestions are instant and reproducible.
import type { VoiceInfo, VoiceSuggestion } from '../../shared/providers';

const FEMALE =
  /\b(woman|women|girl|lady|mother|mom|queen|princess|sister|grandmother|she|her|wife|aunt|witch|nurse)\b/i;
const MALE = /\b(man|men|boy|father|dad|king|prince|brother|grandfather|he|his|husband|uncle|wizard|monk|sailor)\b/i;
const CHILD = /\b(child|children|boy|girl|young|kid|teen|nine|eight|seven|six)\b/i;
const ELDER =
  /\b(old|older|elder|elderly|grandmother|grandfather|grey|gray|silver|ancient|sixties|seventies|eighties)\b/i;

export interface CharacterHint {
  name: string;
  description?: string;
}

/**
 * Score every catalog voice against a character and return the best three
 * (best first). Gender and age words dominate; matching tags add a little.
 */
export function suggestVoices(character: CharacterHint, voices: VoiceInfo[], limit = 3): VoiceSuggestion[] {
  const haystack = (character.name + ' ' + (character.description ?? '')).trim();
  if (!haystack) return [];
  const lower = haystack.toLowerCase();
  const wantsFemale = FEMALE.test(haystack);
  const wantsMale = MALE.test(haystack);
  const wantsChild = CHILD.test(haystack);
  const wantsElder = ELDER.test(haystack);

  const scored = voices.map((voice) => {
    let score = 0;
    const reasons: string[] = [];

    if (wantsFemale && voice.gender === 'female') {
      score += 4;
      reasons.push('female voice for a female character');
    }
    if (wantsMale && voice.gender === 'male') {
      score += 4;
      reasons.push('male voice for a male character');
    }
    const tags = (voice.tags ?? []).map((t) => t.toLowerCase());
    const isChildVoice = tags.some((t) => t.includes('child') || t.includes('young'));

    if (!isChildVoice && ((wantsFemale && voice.gender === 'male') || (wantsMale && voice.gender === 'female'))) {
      score -= 3;
    }

    if (wantsChild && isChildVoice) {
      // A child character should get the child timbre even if the description
      // also contains a gendered noun ("nine year old boy").
      score += 6;
      reasons.push('light, younger timbre');
    }
    if (
      wantsElder &&
      tags.some((t) => t.includes('mature') || t.includes('warm') || t.includes('deep') || t.includes('calm'))
    ) {
      score += 2;
      reasons.push('mature, steady timbre');
    }
    for (const tag of tags) {
      if (tag.length > 2 && lower.includes(tag)) {
        score += 1.5;
        reasons.push('tag "' + tag + '" matches the description');
      }
    }
    if (voice.bestFor && lower.includes(voice.bestFor.toLowerCase())) {
      score += 1;
      reasons.push('marked as good for "' + voice.bestFor + '"');
    }

    return {
      provider: '',
      voice: voice.id,
      label: voice.label,
      score: Math.round(score * 10) / 10,
      reason: reasons.slice(0, 2).join('; ') || 'neutral fit',
    } satisfies VoiceSuggestion;
  });

  scored.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return scored.slice(0, Math.max(1, limit));
}

/** Suggestions for a character across every provider's voice list. */
export function suggestVoicesFor(
  character: CharacterHint,
  pool: { provider: string; voices: VoiceInfo[] }[],
  limit = 3,
): VoiceSuggestion[] {
  const merged = pool.flatMap((entry) =>
    suggestVoices(character, entry.voices, entry.voices.length).map((suggestion) => ({
      ...suggestion,
      provider: entry.provider,
    })),
  );
  merged.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
  return merged.slice(0, Math.max(1, limit));
}
