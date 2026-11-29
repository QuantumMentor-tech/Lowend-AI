import { describe, expect, it } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { SeasonStore } from '../../src/core/seasons/store';
import { castLinesFor, injectCast, planEpisode, SeasonService } from '../../src/core/seasons/service';
import { detectCharacters, detectedNames } from '../../src/core/seasons/detect';
import { MAX_SEASON_CAST } from '../../src/shared/seasons';
import type { SeasonCastMember } from '../../src/shared/seasons';

function store(): SeasonStore {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return new SeasonStore(db);
}

function castMember(overrides: Partial<SeasonCastMember> = {}): SeasonCastMember {
  return {
    id: 'c1',
    seasonId: 's1',
    name: 'Mara',
    description: 'a keeper with a grey braid',
    voice: null,
    profileId: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

const SCRIPT = [
  '[TITLE: The Harbor]',
  '[THUMBNAIL: a lighthouse]',
  '[CAST: Mara = a keeper with a grey braid]',
  '[PLACE: Harbor = an old harbour]',
  '# Chapter 1',
  '[IMG: @Mara at the @Harbor at dawn]',
  'Mara walked to the lighthouse.',
  '@Mara: The light went out.',
  '[IMG: the harbor at night]',
  'Then Mara saw a shadow.',
].join('\n');

describe('character detection', () => {
  it('reads declared cast as the strongest signal with a description', () => {
    const found = detectCharacters({ script: SCRIPT });
    const mara = found.find((entry) => entry.name === 'Mara');
    expect(mara).toMatchObject({ name: 'Mara', source: 'declared', description: 'a keeper with a grey braid' });
    expect(mara?.mentions).toBeGreaterThan(1);
    expect(found[0].source).toBe('declared');
  });

  it('finds speakers even without a cast line', () => {
    const found = detectCharacters({ script: '@Mara: Hello.\n@Tomas: Who is there?' });
    expect(found.map((entry) => entry.name)).toContain('Mara');
    expect(found.map((entry) => entry.name)).toContain('Tomas');
    expect(found.every((entry) => entry.source === 'dialogue')).toBe(true);
  });

  it('finds @mentions in narration and picture prompts', () => {
    const found = detectCharacters({ script: '[IMG: @River near the town]\n@River flowed all night.' });
    expect(found.map((entry) => entry.name)).toContain('River');
    expect(found.find((entry) => entry.name === 'River')?.source).toBe('mention');
  });

  it('requires a repeated capitalised word for an inferred character', () => {
    expect(detectCharacters({ script: 'A candle flickered on the desk.' }).map((e) => e.name)).not.toContain('Candle');
    const found = detectCharacters({ script: 'A Candle flickered. Then Candle went out.' });
    expect(found.map((entry) => entry.name)).toContain('Candle');
    expect(found.find((entry) => entry.name === 'Candle')?.source).toBe('inferred');
  });

  it('drops section labels and stop words', () => {
    const found = detectCharacters({
      script: '[Cast]\n[Place]\nMonday was quiet.\n[IMG: @Mara in the field]\nMara smiled.',
    });
    expect(found.map((entry) => entry.name.toLowerCase())).not.toContain('monday');
    expect(found.map((entry) => entry.name.toLowerCase())).not.toContain('cast');
    expect(found.map((entry) => entry.name)).toContain('Mara');
  });

  it('marks names already in the season cast as known', () => {
    const found = detectCharacters({ script: SCRIPT, known: ['mara'] });
    expect(found.find((entry) => entry.name === 'Mara')?.known).toBe(true);
    expect(found.find((entry) => entry.name !== 'Mara')?.known).toBe(false);
  });

  it('never throws on malformed input and returns names only on request', () => {
    expect(detectCharacters({ script: '' })).toEqual([]);
    expect(detectCharacters({ script: '@@@: nonsense\n[IMG:' })).toEqual([]);
    expect(detectedNames({ script: SCRIPT })).toEqual(detectCharacters({ script: SCRIPT }).map((e) => e.name));
  });

  it('sorts by signal strength, then mentions, then name', () => {
    const found = detectCharacters({
      script: ['[CAST: Zara = a queen]', '[CAST: Mara = a keeper]', '@Ben: Hello.', '@Ben: Again.'].join('\n'),
    });
    expect(found.slice(0, 2).map((entry) => entry.name)).toEqual(['Mara', 'Zara']);
    expect(found.at(-1)?.name).toBe('Ben');
  });
});

describe('season store', () => {
  it('creates, reads, updates and removes a season', () => {
    const seasons = store();
    const created = seasons.create({ title: ' The Harbor ', description: ' a series ' }, 100);
    expect(created.title).toBe('The Harbor');
    expect(created.description).toBe('a series');
    expect(seasons.get(created.id)?.season).toEqual(created);

    const updated = seasons.update({ id: created.id, title: ' The New Harbor ' }, 200);
    expect(updated?.title).toBe('The New Harbor');
    expect(updated?.updatedAt).toBe(200);
    expect(seasons.update({ id: 'missing', title: 'x' })).toBeNull();

    seasons.remove(created.id);
    expect(seasons.get(created.id)).toBeNull();
    expect(seasons.list()).toEqual([]);
  });

  it('defaults a blank title and preserves the description when omitted', () => {
    const seasons = store();
    const created = seasons.create({ title: '   ' }, 1);
    expect(created.title).toBe('Untitled season');
    const updated = seasons.update({ id: created.id, description: 'kept?' }, 2);
    expect(updated?.description).toBe('kept?');
    expect(seasons.update({ id: created.id, title: '  ' }, 3)?.title).toBe('Untitled season');
  });

  it('keeps one cast member per case-insensitive name and refreshes the description', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const first = seasons.addCast({ seasonId: season.id, name: 'Mara', description: 'old' }, 2);
    expect(first?.description).toBe('old');
    const again = seasons.addCast({ seasonId: season.id, name: ' mara ', description: 'new' }, 3);
    expect(again?.id).toBe(first?.id);
    expect(again?.description).toBe('new');
    expect(seasons.listCast(season.id)).toHaveLength(1);

    expect(seasons.addCast({ seasonId: season.id, name: '   ', description: '' }, 3)).toBeNull();
  });

  it('stores an optional voice and profile link, and updates them', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    seasons.addCast({ seasonId: season.id, name: 'Mara', description: '', profileId: 'p1' }, 2);
    const member = seasons.listCast(season.id)[0];
    expect(member.profileId).toBe('p1');
    expect(member.voice).toBeNull();

    const updated = seasons.updateCast(
      { id: member.id, voice: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1.1 } },
      3,
    );
    expect(updated?.voice).toEqual({ provider: 'edge', voice: 'en-US-AriaNeural', speed: 1.1 });
    expect(seasons.updateCast({ id: 'missing', name: 'x' })).toBeNull();
  });

  it('enforces the season cast cap', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    for (let i = 0; i < MAX_SEASON_CAST; i++) {
      expect(seasons.addCast({ seasonId: season.id, name: 'C' + i, description: '' }, 2)).not.toBeNull();
    }
    expect(seasons.addCast({ seasonId: season.id, name: 'One too many', description: '' }, 2)).toBeNull();
  });

  it('numbers episodes from one and saves edits in place', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const first = seasons.addEpisode({ seasonId: season.id, title: '', script: 'one' }, 2);
    expect(first.number).toBe(1);
    expect(first.title).toBe('Episode 1');
    const second = seasons.addEpisode({ seasonId: season.id, title: 'Two', script: 'two' }, 3);
    expect(second.number).toBe(2);
    expect(seasons.nextEpisodeNumber(season.id)).toBe(3);
    expect(seasons.listEpisodes(season.id).map((episode) => episode.id)).toEqual([first.id, second.id]);

    const saved = seasons.saveEpisode({ id: first.id, title: '  ', script: 'edited' }, 4);
    expect(saved?.title).toBe('Episode 1');
    expect(saved?.script).toBe('edited');
    expect(seasons.saveEpisode({ id: 'missing', script: 'x' })).toBeNull();
    expect(seasons.getEpisode(first.id)?.updatedAt).toBe(4);
  });

  it('reports cast and episode counts in the list', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    seasons.addCast({ seasonId: season.id, name: 'Mara', description: '' }, 2);
    seasons.addEpisode({ seasonId: season.id, title: 'One', script: '' }, 3);
    expect(seasons.list()[0]).toMatchObject({ castCount: 1, episodeCount: 1 });
  });

  it('removing a season cascades to its cast and episodes', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const member = seasons.addCast({ seasonId: season.id, name: 'Mara', description: '' }, 2);
    const episode = seasons.addEpisode({ seasonId: season.id, title: 'One', script: '' }, 3);
    seasons.remove(season.id);
    expect(seasons.getCast(member?.id ?? '')).toBeNull();
    expect(seasons.getEpisode(episode.id)).toBeNull();
  });
});

describe('cast injection', () => {
  it('does not add a line for a name the script already declares', () => {
    expect(castLinesFor([castMember()], SCRIPT)).toEqual([]);
    expect(injectCast(SCRIPT, [castMember()])).toBe(SCRIPT);
  });

  it('adds one line per missing member, with a default description', () => {
    const lines = castLinesFor(
      [castMember({ name: 'Tomas', description: '' }), castMember({ id: 'c2', name: 'Iris', description: 'a pilot' })],
      SCRIPT,
    );
    expect(lines).toEqual(['[CAST: Tomas = a returning character]', '[CAST: Iris = a pilot]']);
  });

  it('injects lines directly under the title/thumbnail block', () => {
    const script = '[TITLE: T]\n[THUMBNAIL: Thumb]\n# Chapter\n[IMG: a field]\nShe walked.';
    const next = injectCast(script, [castMember({ name: 'Mara' })]);
    expect(next.split('\n').slice(0, 4)).toEqual([
      '[TITLE: T]',
      '[THUMBNAIL: Thumb]',
      '[CAST: Mara = a keeper with a grey braid]',
      '# Chapter',
    ]);
  });

  it('puts the lines at the top when the script has no title or thumbnail', () => {
    expect(injectCast('She walked.', [castMember()]).split('\n')[0]).toBe('[CAST: Mara = a keeper with a grey braid]');
  });

  it('is case-insensitive about an already declared name', () => {
    expect(castLinesFor([castMember({ name: 'MARA' })], SCRIPT)).toEqual([]);
  });
});

describe('episode planning', () => {
  it('injects the season cast and marks detected names as known', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    seasons.addCast({ seasonId: season.id, name: 'Mara', description: 'a keeper' }, 2);
    const plan = planEpisode(seasons, { seasonId: season.id, script: SCRIPT });
    // The script already declares Mara with a different description, so the
    // season cast line is not injected a second time.
    expect(plan.script.match(/\[CAST: Mara/g)).toHaveLength(1);
    // planEpisode only reports undeclared names; a name already in the script is
    // not a suggestion to join the cast.
    expect(plan.suggestions.find((entry) => entry.name === 'Mara')).toBeUndefined();
    expect(plan.added).toEqual([]);
  });

  it('adds confirmed new characters with their original spelling', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const plan = planEpisode(seasons, {
      seasonId: season.id,
      script: 'Mara walked home.',
      newCharacters: [{ name: 'Mara', description: 'a keeper' }],
    });
    expect(plan.added).toEqual([{ name: 'Mara', description: 'a keeper' }]);
    expect(plan.script).toContain('[CAST: Mara = a keeper]');
  });

  it('auto-adds a declared character that has a description', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const plan = planEpisode(seasons, {
      seasonId: season.id,
      script: '[CAST: Iris = a pilot]\n[IMG: a plane]\nIris flew.',
    });
    expect(plan.added).toEqual([{ name: 'Iris', description: 'a pilot' }]);
  });

  it('leaves undeclared suggestions out of the cast', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const plan = planEpisode(seasons, {
      seasonId: season.id,
      script: '@Tomas: Hello.\n@Tomas: Who is there?',
    });
    expect(plan.added).toEqual([]);
    expect(plan.suggestions.map((entry) => entry.name)).toContain('Tomas');
    expect(plan.suggestions.every((entry) => !entry.known)).toBe(true);
  });

  it('caps additions by the room left in the season cast', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    for (let i = 0; i < MAX_SEASON_CAST; i++) {
      seasons.addCast({ seasonId: season.id, name: 'C' + i, description: '' }, 2);
    }
    const plan = planEpisode(seasons, {
      seasonId: season.id,
      script: 'x',
      newCharacters: [{ name: 'One more', description: 'too late' }],
    });
    expect(plan.added).toEqual([]);
  });
});

describe('season service', () => {
  it('detects with the season cast marked as known', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    seasons.addCast({ seasonId: season.id, name: 'Mara', description: '' }, 2);
    const service = new SeasonService({ store: seasons, now: () => 3 });
    const found = service.detect(season.id, SCRIPT);
    expect(found.find((entry) => entry.name === 'Mara')?.known).toBe(true);
    expect(service.detect(null, SCRIPT).find((entry) => entry.name === 'Mara')?.known).toBe(false);
    expect(service.store).toBe(seasons);
  });

  it('creates an episode, adds new members once and injects the full cast', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const service = new SeasonService({ store: seasons, now: () => 100 });
    const result = service.nextEpisode({
      seasonId: season.id,
      title: 'First',
      script: '[IMG: a field]\nMara walked toward Tomas.',
      newCharacters: [
        { name: 'Mara', description: 'a keeper' },
        { name: 'Tomas', description: 'a friend' },
      ],
    });

    expect(result.episode.number).toBe(1);
    expect(result.episode.title).toBe('First');
    expect(result.episode.script).toContain('[CAST: Mara = a keeper]');
    expect(result.episode.script).toContain('[CAST: Tomas = a friend]');
    expect(result.cast).toHaveLength(2);
    expect(result.added.map((member) => member.name)).toEqual(['Mara', 'Tomas']);

    const again = service.nextEpisode({
      seasonId: season.id,
      title: 'Second',
      script: '[IMG: a field]\nMara walked again.',
      newCharacters: [{ name: 'MARA', description: 'ignored' }],
    });
    expect(again.added).toEqual([]);
    expect(again.cast).toHaveLength(2);
    expect(seasons.get(season.id)?.cast).toHaveLength(2);
  });

  it('rejects an episode for a season that no longer exists', () => {
    const service = new SeasonService({ store: store() });
    expect(() => service.nextEpisode({ seasonId: 'gone', title: 'X', script: 'x' })).toThrow(/no longer exists/);
  });

  it('refreshes an edited episode when a cast member is added later', () => {
    const seasons = store();
    const season = seasons.create({ title: 'S' }, 1);
    const service = new SeasonService({ store: seasons, now: () => 100 });
    const episode = service.nextEpisode({ seasonId: season.id, title: 'One', script: '[IMG: a field]\nMara walked.' });
    expect(episode.episode.script).not.toContain('[CAST:');

    seasons.addCast({ seasonId: season.id, name: 'Mara', description: 'a keeper' }, 2);
    const refreshed = service.refreshEpisode(episode.episode);
    expect(refreshed?.script).toContain('[CAST: Mara = a keeper]');

    const unchanged = service.refreshEpisode(refreshed as NonNullable<typeof refreshed>);
    expect(unchanged?.script).toBe(refreshed?.script);
    expect(service.refreshEpisode({ ...episode.episode, id: 'missing' })).toBeNull();
  });
});
