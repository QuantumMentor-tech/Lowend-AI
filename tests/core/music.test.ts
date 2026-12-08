import { describe, expect, it } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import {
  DEFAULT_MUSIC_SETTINGS,
  chapterMood,
  chapterView,
  estimateMusic,
  groupByChapter,
  planMusic,
  planToBedCues,
  planToCues,
} from '../../src/core/music/service';
import { MusicPlanStore } from '../../src/core/music/store';
import {
  DEFAULT_MUSIC_SEC,
  DEFAULT_SFX_SEC,
  loadLibrary,
  parseLicense,
  parseManifest,
  pickForMood,
  pickForTag,
  usableTracks,
  type MusicLibraryDeps,
} from '../../src/core/music/library';
import { detectMood, detectSfx, moodScores, placementsFromHits, sceneText } from '../../src/core/music/plan';
import type { LibraryTrack, MusicPlan, MusicSceneInput, MusicSettings } from '../../src/shared/music';

function scene(overrides: Partial<MusicSceneInput> = {}): MusicSceneInput {
  return { idx: 0, chapter: '', narration: '', dialogue: [], durationSec: 10, ...overrides };
}

function track(overrides: Partial<LibraryTrack> = {}): LibraryTrack {
  return {
    id: 'm1',
    title: 'Calm Drift',
    kind: 'music',
    file: 'music/calm.mp3',
    path: '/root/music/calm.mp3',
    available: true,
    moods: ['calm'],
    tags: ['calm'],
    durationSec: 60,
    license: null,
    sourceUrl: null,
    unverified: false,
    generated: false,
    ...overrides,
  };
}

function libraryDeps(overrides: Partial<MusicLibraryDeps> = {}): MusicLibraryDeps {
  return {
    roots: ['/root'],
    readManifest: async () => null,
    listFiles: async () => [],
    exists: async () => true,
    ...overrides,
  };
}

function plan(settings: Partial<MusicSettings> = {}): MusicPlan {
  return {
    version: 1,
    projectId: 'p1',
    settings: { ...DEFAULT_MUSIC_SETTINGS, ...settings },
    chapters: [
      { chapter: 'One', sceneIdx: 0, scenes: [0], mood: 'calm', trackId: 'm1', title: 'Calm Drift', reason: 'test' },
      { chapter: 'Two', sceneIdx: 1, scenes: [1], mood: 'epic', trackId: null, title: 'No music', reason: 'none' },
    ],
    sfx: [{ sceneIdx: 0, trigger: 'door creaked', trackId: 's1', title: 'Door' }],
    warnings: [],
  };
}

describe('mood and SFX detection', () => {
  it('scores every matching mood and picks the strongest', () => {
    const scores = moodScores('The children laughed in the quiet village.');
    expect(scores[0].score).toBeGreaterThan(0);
    expect(detectMood('a terrifying scream in the dark')).toBe('horror');
    expect(detectMood('a gentle morning breeze')).toBe('calm');
    expect(detectMood('epic battle and thunder')).toBe('epic');
    expect(detectMood('once upon a time in a village')).toBe('story');
    expect(detectMood('nothing special here')).toBe('story');
    expect(detectMood('nothing special here', 'fun')).toBe('fun');
    expect(scores.every((entry) => entry.score >= 0)).toBe(true);
  });

  it('is stable across repeated calls despite global regexes', () => {
    const text = 'the kids laughed and the kids played';
    const first = moodScores(text).find((entry) => entry.mood === 'kids')?.score;
    const second = moodScores(text).find((entry) => entry.mood === 'kids')?.score;
    expect(second).toBe(first);
  });

  it('combines narration and dialogue as scene text', () => {
    expect(sceneText(scene({ narration: 'Rain fell.', dialogue: [{ speaker: 'Mara', text: 'Listen.' }] }))).toBe(
      'Rain fell. Listen.',
    );
    expect(sceneText(scene())).toBe('');
  });

  it('picks one concrete effect per scene, preferring the specific rule', () => {
    const hits = detectSfx([
      scene({ idx: 0, narration: 'The door creaked open.' }),
      scene({ idx: 1, narration: 'Thunder rolled and rain fell.' }),
      scene({ idx: 2, narration: 'Nothing happened.' }),
    ]);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ sceneIdx: 0, tag: 'door', trigger: 'door creaked' });
    expect(hits[1].tag).toBe('thunder');
    expect(detectSfx([scene({ idx: 0, narration: 'Thunder rolled and rain fell.' })], 2)).toHaveLength(2);
  });

  it('turns hits into placements even when no track matches', () => {
    const hits = detectSfx([scene({ idx: 0, narration: 'A bell rang.' })]);
    const placements = placementsFromHits(hits, (tag) => (tag === 'bell' ? { id: 's1', title: 'Bell' } : null));
    expect(placements[0]).toEqual({ sceneIdx: 0, trigger: 'bell rang', trackId: 's1', title: 'Bell' });
    expect(placementsFromHits(hits, () => null)[0].title).toBe('No matching effect in the library');
  });
});

describe('music library', () => {
  it('parses and validates a manifest, dropping invalid and duplicate entries', () => {
    const parsed = parseManifest({
      tracks: [
        {
          id: 'm1',
          kind: 'music',
          file: 'music/a.mp3',
          moods: ['calm', 'nope'],
          tags: ['soft'],
          license: { name: 'CC0', url: 'https://x' },
        },
        { id: 'm1', kind: 'music', file: 'music/b.mp3' },
        { id: '', kind: 'music', file: 'music/c.mp3' },
        { id: 's1', kind: 'sfx', file: 'sfx/door.mp3' },
      ],
    });
    expect(parsed).toHaveLength(2);
    expect(parsed[0].moods).toEqual(['calm']);
    expect(parsed[0].license).toMatchObject({ name: 'CC0', requiresAttribution: false });
    expect(parseManifest({ nonsense: true })).toEqual([]);
  });

  it('requires a name and URL for a licence', () => {
    expect(parseLicense({ name: 'CC0', url: 'https://x', attribution: 'me' })).toEqual({
      name: 'CC0',
      url: 'https://x',
      attribution: 'me',
      requiresAttribution: true,
    });
    expect(parseLicense({ name: 'CC0' })).toBeNull();
    expect(parseLicense(null)).toBeNull();
  });

  it('marks missing manifest files unavailable and defaults their duration', async () => {
    const deps = libraryDeps({
      readManifest: async () => ({ tracks: [{ id: 'm1', kind: 'music', file: 'music/a.mp3' }] }),
      exists: async () => false,
    });
    const view = await loadLibrary(deps);
    expect(view.tracks[0].available).toBe(false);
    expect(view.tracks[0].path).toBeNull();
    expect(view.tracks[0].durationSec).toBe(DEFAULT_MUSIC_SEC);
    expect(view.roots).toEqual(['/root']);
  });

  it('discovers unlisted audio, marking it unverified without a licence sidecar', async () => {
    const view = await loadLibrary(
      libraryDeps({
        listFiles: async () => ['sfx/click.wav', 'music/extra.mp3', 'notes.txt'],
        exists: async () => true,
        readSidecar: async () => ({ name: 'CC0', url: 'https://x' }),
        readHead: async () => new Uint8Array([1]),
        probeDuration: () => 12.5,
      }),
    );
    expect(view.tracks.map((entry) => entry.id)).toContain('local/sfx/click');
    expect(view.tracks.map((entry) => entry.id)).toContain('local/music/extra');
    expect(view.tracks.find((entry) => entry.id === 'local/sfx/click')?.durationSec).toBe(12.5);
    expect(view.tracks.find((entry) => entry.id === 'local/sfx/click')?.unverified).toBe(false);
    expect(view.tracks.find((entry) => entry.kind === 'music' && entry.generated === false)?.title).toBeTruthy();
    expect(view.tracks.some((entry) => entry.file === 'notes.txt')).toBe(false);
  });

  it('excludes unverified and missing tracks from automatic picks', () => {
    const tracks = [
      track({ id: 'a', moods: ['calm'] }),
      track({ id: 'b', moods: ['calm'], available: false }),
      track({ id: 'c', moods: ['calm'], unverified: true }),
      track({ id: 's', kind: 'sfx', tags: ['door'] }),
    ];
    expect(usableTracks(tracks, 'music').map((entry) => entry.id)).toEqual(['a']);
    expect(pickForMood(tracks, 'calm', 0)?.id).toBe('a');
    expect(pickForMood(tracks, 'epic', 0)?.id).toBe('a');
    expect(pickForMood([], 'calm', 0)).toBeNull();
    expect(pickForTag(tracks, 'door')?.id).toBe('s');
    expect(pickForTag(tracks, 'DOOR')?.id).toBe('s');
    expect(pickForTag(tracks, '')).toBeNull();
    expect(pickForTag(tracks, 'missing')).toBeNull();
  });

  it('uses a default duration for discovered effects with no probe', async () => {
    const view = await loadLibrary(libraryDeps({ listFiles: async () => ['sfx/tap.mp3'] }));
    expect(view.tracks[0].durationSec).toBe(DEFAULT_SFX_SEC);
    expect(view.tracks[0].unverified).toBe(true);
  });
});

describe('music planning', () => {
  const scenes = [
    scene({ idx: 0, chapter: 'One', narration: 'A gentle morning breeze.' }),
    scene({ idx: 1, chapter: 'Two', narration: 'A giant storm and thunder.' }),
  ];

  it('groups consecutive scenes by chapter and mixes their text', () => {
    const groups = groupByChapter([
      scene({ idx: 2, chapter: 'B', narration: 'second', durationSec: 4 }),
      scene({ idx: 0, chapter: 'A', narration: 'first', durationSec: 3 }),
      scene({ idx: 1, chapter: 'A', narration: 'again', durationSec: 2 }),
    ]);
    expect(groups.map((entry) => entry.chapter)).toEqual(['A', 'B']);
    expect(groups[0].scenes).toEqual([0, 1]);
    expect(groups[0].text).toBe('first again');
    expect(groups[0].durationSec).toBe(5);
  });

  it('chooses an explicit mood over the detected one', () => {
    const group = groupByChapter(scenes)[0];
    expect(chapterMood(group, DEFAULT_MUSIC_SETTINGS).mood).toBe('calm');
    expect(chapterMood(group, { ...DEFAULT_MUSIC_SETTINGS, mood: 'epic' })).toEqual({
      mood: 'epic',
      reason: 'Chosen in the music settings.',
    });
  });

  it('picks one track per chapter and finds scene effects', () => {
    const result = planMusic(
      {
        projectId: 'p1',
        settings: { ...DEFAULT_MUSIC_SETTINGS, mood: 'auto' },
        scenes: [scene({ idx: 0, chapter: 'One', narration: 'The door creaked.' })],
      },
      { library: { tracks: [track(), track({ id: 's1', kind: 'sfx', title: 'Door', tags: ['door'] })], roots: [] } },
    );
    expect(result.chapters[0].trackId).toBe('m1');
    expect(result.chapters[0].mood).toBe('story');
    expect(result.chapters[0].reason).toContain('Matched');
    expect(result.sfx[0]).toMatchObject({ trackId: 's1', trigger: 'door creaked' });
    expect(result.warnings).toEqual([]);
  });

  it('honours a manual track override and warns when nothing matches', () => {
    const result = planMusic(
      {
        projectId: 'p1',
        settings: DEFAULT_MUSIC_SETTINGS,
        scenes,
        overrides: { 0: 'mine' },
      },
      { library: { tracks: [track({ id: 'mine', title: 'Mine' })], roots: [] } },
    );
    expect(result.chapters[0].reason).toContain('Picked by you: Mine.');
    expect(result.chapters[1].trackId).toBe('mine');
  });

  it('uses cloud placeholders and records a warning for a missing local track', () => {
    const cloud = planMusic(
      { projectId: 'p1', settings: { ...DEFAULT_MUSIC_SETTINGS, source: 'cloud' }, scenes },
      { library: { tracks: [], roots: [] } },
    );
    expect(cloud.chapters[0].trackId).toBe('cloud/music/calm');
    expect(cloud.chapters[1].trackId).toBe('cloud/music/epic');
    expect(cloud.warnings).toHaveLength(1);

    const empty = planMusic(
      { projectId: 'p1', settings: DEFAULT_MUSIC_SETTINGS, scenes },
      { library: { tracks: [], roots: [] } },
    );
    expect(empty.warnings).toHaveLength(3);
    expect(empty.warnings[0]).toContain('No royalty-free music matched mood');
  });

  it('disables music and SFX entirely when switched off', () => {
    const result = planMusic(
      {
        projectId: 'p1',
        settings: { ...DEFAULT_MUSIC_SETTINGS, musicEnabled: false, sfxEnabled: false },
        scenes: [scene({ narration: 'The door creaked.' })],
      },
      { library: { tracks: [track()], roots: [] } },
    );
    expect(result.chapters[0].trackId).toBeNull();
    expect(result.sfx).toEqual([]);
  });

  it('builds a chapter view with clipped text', () => {
    const view = chapterView(plan(), scenes);
    expect(view).toHaveLength(2);
    expect(view[0]).toMatchObject({ chapter: 'One', sceneIdx: 0, mood: 'calm' });
    expect(view[0].text.length).toBeLessThanOrEqual(240);
  });
});

describe('timed cues', () => {
  const resolve = (id: string) =>
    id === 'm1' ? { path: '/m1.mp3', durationSec: 60 } : id === 's1' ? { path: '/s1.mp3', durationSec: 2 } : null;

  it('anchors each music bed to its chapter start and runs to the next chapter', () => {
    const result = planToCues(
      plan(),
      [
        { idx: 0, startSec: 0, durationSec: 10 },
        { idx: 1, startSec: 10, durationSec: 10 },
      ],
      resolve,
      20,
    );
    expect(result.music).toHaveLength(1);
    expect(result.music[0]).toMatchObject({ kind: 'music', path: '/m1.mp3', startSec: 0, durationSec: 10, loop: true });
    expect(result.music[0].fadeInSec).toBe(1.2);
    expect(result.sfx[0]).toMatchObject({ kind: 'sfx', startSec: 0, durationSec: 2, loop: false });
    expect(result.warnings).toEqual([]);
  });

  it('clamps the last bed to the video length and the fade to half the duration', () => {
    const p = plan();
    p.chapters[1].trackId = 'm1';
    const result = planToCues(
      p,
      [
        { idx: 0, startSec: 18, durationSec: 4 },
        { idx: 1, startSec: 24, durationSec: 4 },
      ],
      resolve,
      20,
    );
    expect(result.music[0].durationSec).toBe(2);
    expect(result.music[0].fadeOutSec).toBe(1);
    expect(result.sfx[0]).toMatchObject({ startSec: 18, durationSec: 2 });
  });

  it('warns for a missing file and skips a chapter whose scene was cut', () => {
    const p = plan();
    p.chapters[0].trackId = 'gone';
    const result = planToCues(p, [{ idx: 0, startSec: 0, durationSec: 5 }], resolve, 10);
    expect(result.music).toEqual([]);
    expect(result.warnings[0]).toContain('not on disk');
  });

  it('produces scene-anchored bed cues for the timeline builder', () => {
    const result = planToBedCues(plan(), resolve);
    expect(result.beds).toEqual([
      {
        sceneIdx: 0,
        path: '/m1.mp3',
        gainDb: DEFAULT_MUSIC_SETTINGS.gainDb,
        fadeInSec: DEFAULT_MUSIC_SETTINGS.fadeSec,
        fadeOutSec: DEFAULT_MUSIC_SETTINGS.fadeOutSec,
        loop: true,
      },
    ]);
    expect(result.sfx[0]).toMatchObject({ sceneIdx: 0, path: '/s1.mp3', durationSec: 2 });
    expect(result.mix).toEqual({ duckUnderVoice: true, duckStrength: 50, loudnessTargetLufs: -14 });
    expect(result.warnings).toEqual([]);
  });

  it('skips disabled music and unresolved tracks in bed cues', () => {
    const p = plan({ musicEnabled: false, sfxEnabled: false });
    const empty = planToBedCues(p, resolve);
    expect(empty.beds).toEqual([]);
    expect(empty.sfx).toEqual([]);
    expect(empty.warnings).toEqual([]);
    const p2 = plan();
    p2.chapters[0].trackId = 'gone';
    p2.sfx[0].trackId = 'gone';
    const result = planToBedCues(p2, resolve);
    expect(result.warnings).toHaveLength(2);
  });

  it('carries per-chapter gain, fades, loop mode and disabled effects', () => {
    const p = plan();
    p.chapters[0] = {
      ...p.chapters[0],
      volumeDb: -30,
      fadeInSec: 0.5,
      fadeOutSec: 2,
      loopMode: 'trim',
    };
    p.sfx[0] = { ...p.sfx[0], enabled: false };
    const result = planToBedCues(p, resolve);
    expect(result.beds[0]).toMatchObject({ gainDb: -30, fadeInSec: 0.5, fadeOutSec: 2, loop: false });
    expect(result.sfx).toEqual([]);
  });
});

describe('music estimate', () => {
  it('is free for a local library plan', () => {
    const result = estimateMusic({
      plan: plan(),
      videoSec: 100,
      estimateMusic: () => ({ amount: 1, currency: 'USD', provider: 'p', model: 'm' }),
      estimateSfx: () => ({ amount: 1, currency: 'USD', provider: 'p', model: 'm' }),
    });
    expect(result).toMatchObject({ amount: 0, musicSeconds: 0, sfxCount: 0, available: true, provider: null });
    expect(result.note).toContain('no cost');
  });

  it('quotes cloud music and effects from the same seconds and count', () => {
    const p = plan({ source: 'cloud', sfxSource: 'cloud' });
    const result = estimateMusic({
      plan: p,
      videoSec: 12.4,
      estimateMusic: (seconds) => ({ amount: seconds * 0.01, currency: 'USD', provider: 'cloud', model: 'music' }),
      estimateSfx: (count) => ({ amount: count * 0.5, currency: 'USD', provider: 'cloud', model: 'sfx' }),
    });
    expect(result.musicSeconds).toBe(12);
    expect(result.sfxCount).toBe(1);
    expect(result.amount).toBe(0.62);
    expect(result.provider).toBe('cloud');
    expect(result.model).toBe('music');
    expect(result.note).toContain('12s of generated music');
  });

  it('reports unavailable when a cloud provider has no quote', () => {
    const result = estimateMusic({
      plan: plan({ source: 'cloud' }),
      videoSec: 10,
      estimateMusic: () => null,
      estimateSfx: () => null,
    });
    expect(result.available).toBe(false);
    expect(result.amount).toBe(0);
    expect(result.note).toContain('needs a provider key');
  });
});

describe('music plan store', () => {
  it('saves, reads and removes a saved plan', () => {
    const db = openDatabase(':memory:');
    migrate(db, MIGRATIONS);
    const store = new MusicPlanStore(db);
    const saved = plan();
    store.save(saved, 1);
    expect(store.get('p1')).toEqual(saved);
    store.remove('p1');
    expect(store.get('p1')).toBeNull();
  });

  it('rejects a corrupt or wrong-version plan', () => {
    const db = openDatabase(':memory:');
    migrate(db, MIGRATIONS);
    const store = new MusicPlanStore(db);
    db.prepare('INSERT INTO music_plans (project_id, plan, updated_at) VALUES (?, ?, ?)').run('p1', 'bad json', 1);
    expect(store.get('p1')).toBeNull();
    db.prepare('UPDATE music_plans SET plan = ? WHERE project_id = ?').run(JSON.stringify({ version: 99 }), 'p1');
    expect(store.get('p1')).toBeNull();
  });
});
