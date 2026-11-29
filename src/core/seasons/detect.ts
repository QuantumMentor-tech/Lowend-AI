// Season cast detection: read a script and propose the characters in it, so the
// user confirms a list instead of typing one. Declaration lines win; a spoken
// name or an @mention is still a strong signal, and a capitalised name that acts
// like a character is a weak one.
import type { CharacterDetectionSource, DetectedCharacter } from '../../shared/seasons';
import { parseScript } from '../script';

/** Words that look like names but are never characters. */
const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'but',
  'or',
  'if',
  'then',
  'when',
  'while',
  'after',
  'before',
  'chapter',
  'scene',
  'part',
  'act',
  'title',
  'thumbnail',
  'cast',
  'place',
  'img',
  'i',
  'he',
  'she',
  'they',
  'we',
  'you',
  'it',
  'his',
  'her',
  'their',
  'our',
  'your',
  'my',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'god',
  'lord',
  'sir',
  'madam',
]);

interface Sighting {
  name: string;
  source: CharacterDetectionSource;
  mentions: number;
  firstLine: number;
  description: string;
}

function isNameLike(value: string): boolean {
  const name = value.trim();
  if (!name || name.length > 40) return false;
  if (STOP_WORDS.has(name.toLowerCase())) return false;
  if (!/^\p{Lu}/u.test(name)) return false;
  return name.split(/\s+/).length <= 4;
}

/**
 * Detect characters in a script. Never throws: a malformed script simply yields
 * fewer suggestions.
 */
export function detectCharacters(input: { script: string; known?: string[] }): DetectedCharacter[] {
  const script = String(input.script ?? '');
  const parsed = parseScript(script);
  const knownNames = new Set((input.known ?? []).map((name) => name.trim().toLowerCase()));
  const found = new Map<string, Sighting>();

  const key = (name: string) => name.trim().toLowerCase();

  const record = (name: string, source: CharacterDetectionSource, line: number, description = '') => {
    const clean = name.trim().replace(/^@+/, '');
    if (!isNameLike(clean)) return;
    const id = key(clean);
    const existing = found.get(id);
    const rank: Record<CharacterDetectionSource, number> = {
      declared: 4,
      dialogue: 3,
      mention: 2,
      inferred: 1,
    };
    if (!existing) {
      found.set(id, { name: clean, source, mentions: 1, firstLine: line, description });
      return;
    }
    existing.mentions += 1;
    if (rank[source] > rank[existing.source]) {
      existing.source = source;
      if (description) existing.description = description;
    }
    if (line > 0 && (existing.firstLine === 0 || line < existing.firstLine)) existing.firstLine = line;
  };

  // 1. Declared cast: the strongest signal, and the only one with a description.
  for (const entity of parsed.cast) record(entity.name, 'declared', entity.line, entity.description);

  // 2. Speakers in dialogue, even when the cast line is missing.
  for (const scene of parsed.scenes) {
    for (const line of scene.dialogue) record(line.speaker, 'dialogue', line.line);
  }

  // 3. @mentions anywhere in a picture prompt or narration.
  for (const scene of parsed.scenes) {
    const text = scene.imgPrompt + ' ' + scene.narration;
    // One token per mention: a trailing phrase like "@Mara in the field" is not
    // a character name. Multi-word names come from [CAST:] declarations instead.
    for (const match of text.matchAll(/@([\p{L}\p{N}_][\p{L}\p{N}_'’.]*)/gu)) {
      record(match[1], 'mention', scene.startLine);
    }
  }

  // 4. Capitalised names that recur: weak, but catches an undeclared character.
  const lines = script.split(/\r\n|\r|\n/);
  lines.forEach((raw, i) => {
    const line = i + 1;
    const text = raw.trim();
    if (!text || text.startsWith('[') || text.startsWith('#')) return;
    // Skip the speaker of a dialogue line: it was already recorded as dialogue.
    const body = text.startsWith('@') ? text.replace(/^@[^:：]{1,40}[:：]\s*/, '') : text;
    for (const match of body.matchAll(/\b(\p{Lu}[\p{L}'-]{2,}(?:\s+\p{Lu}[\p{L}'-]{2,})?)\b/gu)) {
      // "Then Candle went out" must be read as Candle, not "Then Candle".
      const name = match[1]
        .split(/\s+/)
        .filter((word) => !STOP_WORDS.has(word.toLowerCase()))
        .join(' ');
      if (isNameLike(name)) record(name, 'inferred', line);
    }
  });

  // An inferred name seen only once is probably a place or a capitalised word.
  const out: DetectedCharacter[] = [];
  for (const sighting of found.values()) {
    if (sighting.source === 'inferred' && sighting.mentions < 2) continue;
    out.push({
      name: sighting.name,
      description: sighting.description,
      source: sighting.source,
      mentions: sighting.mentions,
      firstLine: sighting.firstLine,
      known: knownNames.has(key(sighting.name)),
    });
  }

  const rank: Record<CharacterDetectionSource, number> = { declared: 4, dialogue: 3, mention: 2, inferred: 1 };
  return out.sort((a, b) => rank[b.source] - rank[a.source] || b.mentions - a.mentions || a.name.localeCompare(b.name));
}

/** Names only, for merging into a season cast. */
export function detectedNames(input: { script: string; known?: string[] }): string[] {
  return detectCharacters(input).map((entry) => entry.name);
}
