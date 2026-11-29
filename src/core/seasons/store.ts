// Durable seasons: one cast and one episode list per season. The cast is stored
// at season level, so an episode script never has to re-describe a character.
import type { Db } from '../db/sqlite';
import { transaction } from '../db/sqlite';
import type { Season, SeasonCastMember, SeasonDetail, SeasonEpisode, SeasonSummary } from '../../shared/seasons';
import { MAX_SEASON_CAST } from '../../shared/seasons';

interface SeasonRow {
  id: string;
  title: string;
  description: string;
  created_at: number;
  updated_at: number;
}

interface CastRow {
  id: string;
  season_id: string;
  name: string;
  description: string;
  voice_provider: string | null;
  voice_id: string | null;
  voice_speed: number | null;
  profile_id: string | null;
  created_at: number;
  updated_at: number;
}

interface EpisodeRow {
  id: string;
  season_id: string;
  number: number;
  title: string;
  script: string;
  created_at: number;
  updated_at: number;
}

function toSeason(row: SeasonRow): Season {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toCast(row: CastRow): SeasonCastMember {
  return {
    id: row.id,
    seasonId: row.season_id,
    name: row.name,
    description: row.description,
    voice:
      row.voice_provider && row.voice_id
        ? {
            provider: row.voice_provider,
            voice: row.voice_id,
            ...(typeof row.voice_speed === 'number' ? { speed: row.voice_speed } : {}),
          }
        : null,
    profileId: row.profile_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toEpisode(row: EpisodeRow): SeasonEpisode {
  return {
    id: row.id,
    seasonId: row.season_id,
    number: row.number,
    title: row.title,
    script: row.script,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function newId(prefix: string, now: number): string {
  return prefix + '-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

export class SeasonStore {
  constructor(private readonly db: Db) {}

  list(): SeasonSummary[] {
    const rows = this.db.prepare('SELECT * FROM seasons ORDER BY updated_at DESC').all() as unknown as SeasonRow[];
    if (rows.length === 0) return [];
    const cast = this.db
      .prepare('SELECT season_id, COUNT(*) AS n FROM season_cast GROUP BY season_id')
      .all() as unknown as { season_id: string; n: number }[];
    const episodes = this.db
      .prepare('SELECT season_id, COUNT(*) AS n FROM season_episodes GROUP BY season_id')
      .all() as unknown as { season_id: string; n: number }[];
    const castCount = new Map(cast.map((row) => [row.season_id, row.n]));
    const episodeCount = new Map(episodes.map((row) => [row.season_id, row.n]));
    return rows.map((row) => ({
      season: toSeason(row),
      castCount: castCount.get(row.id) ?? 0,
      episodeCount: episodeCount.get(row.id) ?? 0,
    }));
  }

  get(id: string): SeasonDetail | null {
    const row = this.db.prepare('SELECT * FROM seasons WHERE id = ?').get(id) as unknown as SeasonRow | undefined;
    if (!row) return null;
    const cast = this.db
      .prepare('SELECT * FROM season_cast WHERE season_id = ? ORDER BY created_at ASC, name ASC')
      .all(id) as unknown as CastRow[];
    const episodes = this.db
      .prepare('SELECT * FROM season_episodes WHERE season_id = ? ORDER BY number ASC')
      .all(id) as unknown as EpisodeRow[];
    return { season: toSeason(row), cast: cast.map(toCast), episodes: episodes.map(toEpisode) };
  }

  create(input: { title: string; description?: string }, now = Date.now()): Season {
    const id = newId('season', now);
    this.db
      .prepare('INSERT INTO seasons (id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, input.title.trim() || 'Untitled season', (input.description ?? '').trim(), now, now);
    return toSeason(this.db.prepare('SELECT * FROM seasons WHERE id = ?').get(id) as unknown as SeasonRow);
  }

  update(input: { id: string; title?: string; description?: string }, now = Date.now()): Season | null {
    const current = this.db.prepare('SELECT * FROM seasons WHERE id = ?').get(input.id) as unknown as
      SeasonRow | undefined;
    if (!current) return null;
    const title = input.title === undefined ? current.title : input.title.trim() || current.title;
    const description = input.description === undefined ? current.description : input.description.trim();
    this.db
      .prepare('UPDATE seasons SET title = ?, description = ?, updated_at = ? WHERE id = ?')
      .run(title, description, now, input.id);
    return toSeason(this.db.prepare('SELECT * FROM seasons WHERE id = ?').get(input.id) as unknown as SeasonRow);
  }

  remove(id: string): void {
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM season_episodes WHERE season_id = ?').run(id);
      this.db.prepare('DELETE FROM season_cast WHERE season_id = ?').run(id);
      this.db.prepare('DELETE FROM seasons WHERE id = ?').run(id);
    });
  }

  /* ---------------------------------------------------------------- cast */

  addCast(
    input: { seasonId: string; name: string; description: string; profileId?: string | null },
    now = Date.now(),
  ): SeasonCastMember | null {
    const name = input.name.trim();
    if (!name) return null;
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM season_cast WHERE season_id = ?').get(input.seasonId) as {
      n: number;
    };
    if ((count?.n ?? 0) >= MAX_SEASON_CAST) return null;

    const existing = this.findCast(input.seasonId, name);
    if (existing) {
      // Re-adding a known name refreshes its description instead of duplicating.
      if (input.description.trim() && input.description.trim() !== existing.description) {
        this.db
          .prepare('UPDATE season_cast SET description = ?, updated_at = ? WHERE id = ?')
          .run(input.description.trim(), now, existing.id);
        return this.getCast(existing.id);
      }
      return existing;
    }

    const id = newId('cast', now);
    this.db
      .prepare(
        'INSERT INTO season_cast (id, season_id, name, description, voice_provider, voice_id, voice_speed, profile_id,' +
          ' created_at, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)',
      )
      .run(id, input.seasonId, name, input.description.trim(), input.profileId ?? null, now, now);
    return this.getCast(id);
  }

  getCast(id: string): SeasonCastMember | null {
    const row = this.db.prepare('SELECT * FROM season_cast WHERE id = ?').get(id) as unknown as CastRow | undefined;
    return row ? toCast(row) : null;
  }

  findCast(seasonId: string, name: string): SeasonCastMember | null {
    const row = this.db
      .prepare('SELECT * FROM season_cast WHERE season_id = ? AND lower(name) = lower(?)')
      .get(seasonId, name.trim()) as unknown as CastRow | undefined;
    return row ? toCast(row) : null;
  }

  listCast(seasonId: string): SeasonCastMember[] {
    const rows = this.db
      .prepare('SELECT * FROM season_cast WHERE season_id = ? ORDER BY created_at ASC, name ASC')
      .all(seasonId) as unknown as CastRow[];
    return rows.map(toCast);
  }

  updateCast(
    input: { id: string; name?: string; description?: string; voice?: SeasonCastMember['voice'] },
    now = Date.now(),
  ): SeasonCastMember | null {
    const current = this.getCast(input.id);
    if (!current) return null;
    const name = input.name === undefined ? current.name : input.name.trim() || current.name;
    const description = input.description === undefined ? current.description : input.description.trim();
    const voice = input.voice === undefined ? current.voice : input.voice;
    this.db
      .prepare(
        'UPDATE season_cast SET name = ?, description = ?, voice_provider = ?, voice_id = ?, voice_speed = ?,' +
          ' updated_at = ? WHERE id = ?',
      )
      .run(
        name,
        description,
        voice?.provider ?? null,
        voice?.voice ?? null,
        typeof voice?.speed === 'number' ? voice.speed : null,
        now,
        input.id,
      );
    return this.getCast(input.id);
  }

  removeCast(id: string): void {
    this.db.prepare('DELETE FROM season_cast WHERE id = ?').run(id);
  }

  /* ------------------------------------------------------------ episodes */

  nextEpisodeNumber(seasonId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(number), 0) AS n FROM season_episodes WHERE season_id = ?')
      .get(seasonId) as { n: number };
    return (row?.n ?? 0) + 1;
  }

  addEpisode(
    input: { seasonId: string; title: string; script: string; number?: number },
    now = Date.now(),
  ): SeasonEpisode {
    const number = input.number ?? this.nextEpisodeNumber(input.seasonId);
    const id = newId('ep', now);
    this.db
      .prepare(
        'INSERT INTO season_episodes (id, season_id, number, title, script, created_at, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, input.seasonId, number, input.title.trim() || 'Episode ' + number, input.script, now, now);
    this.db.prepare('UPDATE seasons SET updated_at = ? WHERE id = ?').run(now, input.seasonId);
    return this.getEpisode(id) as SeasonEpisode;
  }

  getEpisode(id: string): SeasonEpisode | null {
    const row = this.db.prepare('SELECT * FROM season_episodes WHERE id = ?').get(id) as unknown as
      EpisodeRow | undefined;
    return row ? toEpisode(row) : null;
  }

  listEpisodes(seasonId: string): SeasonEpisode[] {
    const rows = this.db
      .prepare('SELECT * FROM season_episodes WHERE season_id = ? ORDER BY number ASC')
      .all(seasonId) as unknown as EpisodeRow[];
    return rows.map(toEpisode);
  }

  saveEpisode(input: { id: string; title?: string; script?: string }, now = Date.now()): SeasonEpisode | null {
    const current = this.getEpisode(input.id);
    if (!current) return null;
    const title = input.title === undefined ? current.title : input.title.trim() || current.title;
    const script = input.script === undefined ? current.script : input.script;
    this.db
      .prepare('UPDATE season_episodes SET title = ?, script = ?, updated_at = ? WHERE id = ?')
      .run(title, script, now, input.id);
    this.db.prepare('UPDATE seasons SET updated_at = ? WHERE id = ?').run(now, current.seasonId);
    return this.getEpisode(input.id);
  }
}
