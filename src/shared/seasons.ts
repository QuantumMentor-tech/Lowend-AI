// Seasons: a series that owns one cast and one set of places, reused by every
// episode. An episode is just a title plus a script; characters declared at
// season level never have to be re-described, and new ones are added once.
export interface Season {
  id: string;
  title: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

/** A cast member stored at season level and reused by every episode. */
export interface SeasonCastMember {
  id: string;
  seasonId: string;
  name: string;
  description: string;
  /** Voice used for this character across the season. */
  voice: { provider: string; voice: string; speed?: number } | null;
  /** Character Studio profile this member is backed by, when sheets exist. */
  profileId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SeasonEpisode {
  id: string;
  seasonId: string;
  /** 1-based position inside the season. */
  number: number;
  title: string;
  script: string;
  createdAt: number;
  updatedAt: number;
}

export interface SeasonSummary {
  season: Season;
  castCount: number;
  episodeCount: number;
}

export interface SeasonDetail {
  season: Season;
  cast: SeasonCastMember[];
  episodes: SeasonEpisode[];
}

/** Why a name was suggested as a character. */
export type CharacterDetectionSource = 'declared' | 'dialogue' | 'mention' | 'inferred';

export interface DetectedCharacter {
  name: string;
  description: string;
  source: CharacterDetectionSource;
  /** How many times the name appears in the script. */
  mentions: number;
  /** 1-based script line of the first sighting. */
  firstLine: number;
  /** True when the season cast already has this name. */
  known: boolean;
}

export interface DetectCharactersInput {
  script: string;
  /** Season whose cast counts as already known, when the user is inside one. */
  seasonId?: string;
  /** Names already in the season cast, so the UI can tick them by default. */
  known?: string[];
}

export interface NextEpisodeInput {
  seasonId: string;
  title: string;
  script: string;
  /** Characters the episode introduces; they join the season cast. */
  newCharacters?: { name: string; description: string }[];
}

export interface NextEpisodeResult {
  episode: SeasonEpisode;
  cast: SeasonCastMember[];
  /** Members created by this call. */
  added: SeasonCastMember[];
  /** Names that were detected but not added, for the "confirm" step. */
  suggestions: DetectedCharacter[];
}

export interface SeasonsApi {
  list(): Promise<SeasonSummary[]>;
  create(input: { title: string; description?: string }): Promise<Season>;
  update(input: { id: string; title?: string; description?: string }): Promise<Season | null>;
  remove(id: string): Promise<{ ok: boolean }>;
  get(id: string): Promise<SeasonDetail | null>;
  addCast(input: { seasonId: string; name: string; description: string }): Promise<SeasonCastMember | null>;
  updateCast(input: {
    id: string;
    name?: string;
    description?: string;
    voice?: SeasonCastMember['voice'];
  }): Promise<SeasonCastMember | null>;
  removeCast(id: string): Promise<{ ok: boolean }>;
  /** Names found in a script, so the user can confirm them before saving. */
  detect(input: DetectCharactersInput): Promise<DetectedCharacter[]>;
  nextEpisode(input: NextEpisodeInput): Promise<NextEpisodeResult>;
  episode(id: string): Promise<SeasonEpisode | null>;
  /** Save an edited episode script. */
  saveEpisode(input: { id: string; title?: string; script?: string }): Promise<SeasonEpisode | null>;
}

export const MAX_SEASON_CAST = 60;
