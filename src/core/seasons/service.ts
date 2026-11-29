// Season episodes. The point of a season is that the cast is written once: a new
// episode's script gets the season cast injected as [CAST:] lines if it lacks
// them, and a character introduced mid-season is added to the cast exactly once.
import type {
  DetectedCharacter,
  NextEpisodeInput,
  NextEpisodeResult,
  SeasonCastMember,
  SeasonEpisode,
} from '../../shared/seasons';
import { MAX_SEASON_CAST } from '../../shared/seasons';
import { parseScript } from '../script';
import { detectCharacters } from './detect';
import type { SeasonStore } from './store';

export interface SeasonServiceDeps {
  store: SeasonStore;
  now?: () => number;
}

/** A [CAST: Name = description] line for every member the script does not declare. */
export function castLinesFor(members: SeasonCastMember[], script: string): string[] {
  const parsed = parseScript(script);
  const declared = new Set(parsed.cast.map((entity) => entity.name.trim().toLowerCase()));
  return members
    .filter((member) => !declared.has(member.name.trim().toLowerCase()))
    .map((member) => '[CAST: ' + member.name + ' = ' + (member.description || 'a returning character') + ']');
}

/**
 * Put missing cast lines directly under the title/thumbnail block so the script
 * keeps its shape. A script with no [IMG:] yet still gets them at the top.
 */
export function injectCast(script: string, members: SeasonCastMember[]): string {
  const lines = castLinesFor(members, script);
  if (lines.length === 0) return script;

  const rows = String(script ?? '').split(/\r\n|\r|\n/);
  let insertAt = 0;
  for (let i = 0; i < rows.length; i++) {
    if (/^\s*\[(TITLE|THUMBNAIL)\s*:/i.test(rows[i])) insertAt = i + 1;
  }
  const next = [...rows.slice(0, insertAt), ...lines, ...rows.slice(insertAt)];
  return next.join('\n');
}

export interface EpisodePlan {
  script: string;
  added: { name: string; description: string }[];
  suggestions: DetectedCharacter[];
}

/**
 * Everything `nextEpisode` will do, without writing anything. The UI calls this
 * to show the confirm step (which detected names will join the cast).
 */
export function planEpisode(
  store: SeasonStore,
  input: { seasonId: string; script: string; newCharacters?: { name: string; description: string }[] },
): EpisodePlan {
  const cast = store.listCast(input.seasonId);
  const known = cast.map((member) => member.name);
  const detected = detectCharacters({ script: input.script, known });

  // Keyed by lowercased name so de-duplication is case-insensitive, but the
  // original spelling is kept: a cast member named "Mara" must not become "mara".
  const declared = new Map<string, { name: string; description: string }>();
  const knownNames = new Set(cast.map((member) => member.name.trim().toLowerCase()));
  for (const character of input.newCharacters ?? []) {
    const name = character.name.trim();
    const key = name.toLowerCase();
    if (!name || knownNames.has(key)) continue;
    declared.set(key, { name, description: character.description.trim() });
  }
  // A detected name that has a [CAST:] description is safe to add automatically.
  for (const entry of detected) {
    if (entry.known || knownNames.has(entry.name.toLowerCase()) || declared.has(entry.name.toLowerCase())) continue;
    if (entry.source === 'declared' && entry.description.trim())
      declared.set(entry.name.toLowerCase(), { name: entry.name, description: entry.description.trim() });
  }

  const room = Math.max(0, MAX_SEASON_CAST - cast.length);
  const added = [...declared.values()]
    .slice(0, room)
    .map((entry) => ({ name: entry.name, description: entry.description }));

  const additions: SeasonCastMember[] = added.map((entry) => ({
    id: '',
    seasonId: input.seasonId,
    name: entry.name,
    description: entry.description,
    voice: null,
    profileId: null,
    createdAt: 0,
    updatedAt: 0,
  }));

  return {
    script: injectCast(input.script, [...cast, ...additions]),
    added,
    suggestions: detected.filter((entry) => !entry.known),
  };
}

export class SeasonService {
  constructor(private readonly deps: SeasonServiceDeps) {}

  get store(): SeasonStore {
    return this.deps.store;
  }

  /** Characters in a script, with the season cast marked as known. */
  detect(seasonId: string | null, script: string): DetectedCharacter[] {
    const known = seasonId ? this.deps.store.listCast(seasonId).map((member) => member.name) : [];
    return detectCharacters({ script, known });
  }

  /**
   * Create the next episode: add the confirmed new characters to the season cast,
   * then save the script with the whole cast injected.
   */
  nextEpisode(input: NextEpisodeInput): NextEpisodeResult {
    const now = this.deps.now ?? Date.now;
    const detail = this.deps.store.get(input.seasonId);
    if (!detail) throw new Error('That season no longer exists.');

    const plan = planEpisode(this.deps.store, input);
    const added: SeasonCastMember[] = [];
    for (const entry of plan.added) {
      const member = this.deps.store.addCast(
        { seasonId: input.seasonId, name: entry.name, description: entry.description },
        now(),
      );
      if (member) added.push(member);
    }

    const cast = this.deps.store.listCast(input.seasonId);
    const script = injectCast(input.script, cast);
    const episode = this.deps.store.addEpisode({ seasonId: input.seasonId, title: input.title, script }, now());

    return { episode, cast, added, suggestions: plan.suggestions };
  }

  /** Re-inject the current cast into an edited episode (after adding a member). */
  refreshEpisode(episode: SeasonEpisode): SeasonEpisode | null {
    const cast = this.deps.store.listCast(episode.seasonId);
    const script = injectCast(episode.script, cast);
    if (script === episode.script) return episode;
    return this.deps.store.saveEpisode({ id: episode.id, script });
  }
}
