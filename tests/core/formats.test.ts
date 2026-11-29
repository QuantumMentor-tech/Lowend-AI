import { describe, expect, it, vi } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import {
  cleanLyrics,
  doodleScenes,
  doodlePicturePrompt,
  FormatPlanStore,
  parseLyrics,
  planDoodle,
  planRhyme,
  planTrailer,
  rhymeBeatStarts,
  rhymePicturePrompt,
  rhymeRequest,
  rhymeScenes,
  shortCard,
  trailerScenes,
  writeExplainer,
  writeRhyme,
} from '../../src/core/formats';
import {
  estimateRhymeWords,
  lineDurationSec,
  applyRhymeTimings,
  RHYME_WORDS_PER_SEC,
} from '../../src/core/formats/karaoke';
import { coerceLinesPerPicture, DOODLE_SECONDS_PER_PICTURE } from '../../src/core/formats/plan';
import type { DoodleSettings, RhymeLinesPerPicture, TrailerSettings } from '../../src/shared/formats';
import type { ProviderRouter } from '../../src/core/providers/router';

function scenes(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    idx,
    chapter: 'Chapter ' + idx,
    narration: 'A short sentence here. Another one follows.',
    imgPrompt: 'a clear picture ' + idx,
    estDurationSec: 4,
  }));
}

const DOODLE: DoodleSettings = { secondsPerPicture: 2, hardCuts: true, textCards: true, style: 'stick' };
const TRAILER: TrailerSettings = {
  targetSec: 30,
  aspects: ['16:9', '9:16'],
  includeTitleCard: true,
  includeEndCard: true,
};
const LYRICS =
  'Twinkle, twinkle little star\nHow I wonder what you are\n\nUp above the world so high\nLike a diamond in the sky';

function routerReturning(text: string): ProviderRouter {
  return {
    run: vi.fn(async () => ({
      asset: { text },
      offeringId: 'o1',
      provider: 'openrouter',
      model: 'm1',
      attempts: 1,
      durationMs: 5,
      cost: { estimated: 0.01, actual: 0.01, currency: 'USD' },
    })),
  } as unknown as ProviderRouter;
}

describe('rhyme lyric parsing', () => {
  it('numbers lines and tracks stanzas across blank lines', () => {
    const lines = parseLyrics(LYRICS);
    expect(lines.map((line) => line.index)).toEqual([1, 2, 3, 4]);
    expect(lines.map((line) => line.stanza)).toEqual([0, 0, 1, 1]);
    expect(lines[0].text).toBe('Twinkle, twinkle little star');
  });

  it('drops section labels and accepts Windows line endings', () => {
    const lines = parseLyrics('[Verse]\r\nOne\r\n(Chorus)\r\nTwo\r\n');
    expect(lines.map((line) => line.text)).toEqual(['One', 'Two']);
  });

  it('coerces lines per picture to the allowed values', () => {
    expect(coerceLinesPerPicture(1)).toBe(1);
    expect(coerceLinesPerPicture(4)).toBe(4);
    expect(coerceLinesPerPicture(2)).toBe(2);
    expect(coerceLinesPerPicture('3')).toBe(2);
    expect(coerceLinesPerPicture(null)).toBe(2);
  });
});

describe('rhyme planner', () => {
  it('groups two lines per picture by default and times every beat', () => {
    const plan = planRhyme({ lyrics: LYRICS });
    expect(plan.lines).toHaveLength(4);
    expect(plan.beats).toHaveLength(2);
    expect(plan.pictureCount).toBe(2);
    expect(plan.beats[0].lines.map((line) => line.text)).toEqual([
      'Twinkle, twinkle little star',
      'How I wonder what you are',
    ]);
    expect(plan.beats[0].durationSec).toBeGreaterThan(0);
    expect(plan.beats[0].stanza).toBe(0);
    expect(plan.beats[1].stanza).toBe(1);
    expect(plan.estimatedSec).toBeCloseTo(
      plan.beats.reduce((sum, beat) => sum + beat.durationSec, 0),
      2,
    );
    expect(plan.warnings).toEqual([]);
  });

  it('honours one or four lines per picture', () => {
    expect(planRhyme({ lyrics: LYRICS, linesPerPicture: 1 }).pictureCount).toBe(4);
    expect(planRhyme({ lyrics: LYRICS, linesPerPicture: 4 }).pictureCount).toBe(1);
  });

  it('returns a warning for empty lyrics', () => {
    const plan = planRhyme({ lyrics: '   ' });
    expect(plan.beats).toEqual([]);
    expect(plan.pictureCount).toBe(0);
    expect(plan.estimatedSec).toBe(0);
    expect(plan.warnings[0]).toContain('no lyrics');
  });

  it('warns about long lines and very long rhymes', () => {
    const longLine = Array.from({ length: 20 }, () => 'word').join(' ');
    const plan = planRhyme({ lyrics: Array.from({ length: 20 }, () => longLine).join('\n') });
    expect(plan.warnings).toContain(
      'Some lines are long for a rhyme; shorter lines are easier to sing and to caption.',
    );
  });

  it('builds a concrete picture prompt from the beat text', () => {
    expect(rhymePicturePrompt('a cat sat', 0)).toContain('Show exactly this moment: a cat sat');
    expect(rhymePicturePrompt('a cat sat', 2)).toContain(', verse 3');
  });

  it('carries music, singer, karaoke and source choices into the plan', () => {
    const plan = planRhyme({
      lyrics: LYRICS,
      settings: {
        musicStyle: 'custom',
        customStyle: 'soft marimba',
        singer: { provider: 'elevenlabs', voice: 'Rachel', speed: 1 },
        karaoke: false,
        lyricsSource: 'ai',
      },
    });
    expect(plan.settings).toEqual({
      musicStyle: 'custom',
      customStyle: 'soft marimba',
      singer: { provider: 'elevenlabs', voice: 'Rachel', speed: 1 },
      karaoke: false,
      lyricsSource: 'ai',
    });
    expect(plan.warnings).toContain('Music direction: soft marimba.');
    expect(plan.warnings).toContain('Singer: Rachel via elevenlabs.');
    expect(plan.warnings).toContain('Word-by-word captions are off; the rhyme will use ordinary timed captions.');
    expect(plan.warnings).toContain('These lyrics were written with AI; review them before publishing.');
  });
});

describe('karaoke timings', () => {
  it('weights syllables so longer words hold the highlight longer', () => {
    const plan = planRhyme({ lyrics: 'a cat sat\nI wonder' });
    const words = estimateRhymeWords(plan);
    expect(words.map((word) => word.text)).toEqual(['a', 'cat', 'sat', 'I', 'wonder']);
    expect(words[0].start).toBe(0);
    for (let i = 1; i < words.length; i++) expect(words[i].start).toBeGreaterThanOrEqual(words[i - 1].end);
    expect(words[4].end - words[4].start).toBeGreaterThan(words[0].end - words[0].start);
  });

  it('honours a start offset', () => {
    const plan = planRhyme({ lyrics: 'one two' });
    expect(estimateRhymeWords(plan, 5)[0].start).toBe(5);
  });

  it('gives a minimum length to a short line', () => {
    expect(lineDurationSec({ index: 1, text: 'hi', stanza: 0 })).toBe(0.8);
    expect(lineDurationSec({ index: 1, text: 'one two three', stanza: 0 })).toBeCloseTo(3 / RHYME_WORDS_PER_SEC, 2);
  });

  it('places beat starts at the cumulative sung length', () => {
    const lyrics = Array.from({ length: 8 }, () => 'one two three four').join('\n');
    const plan = planRhyme({ lyrics, linesPerPicture: 1 });
    expect(plan.beats.length).toBeGreaterThan(1);
    const starts = rhymeBeatStarts(plan, 1);
    expect(starts[0]).toBe(1);
    expect(starts[1]).toBeCloseTo(1 + plan.beats[0].durationSec, 3);
  });

  it('can re-time an existing plan from its lines', () => {
    const plan = planRhyme({ lyrics: 'one two\nthree four' });
    const retimed = applyRhymeTimings({ ...plan, beats: plan.beats.map((beat) => ({ ...beat, durationSec: 99 })) });
    expect(retimed.beats[0].durationSec).toBeLessThan(99);
    expect(retimed.estimatedSec).toBeCloseTo(
      retimed.beats.reduce((sum, beat) => sum + beat.durationSec, 0),
      2,
    );
  });
});

describe('doodle planner', () => {
  it('makes a new picture roughly every two seconds, without crossing scenes', () => {
    const plan = planDoodle({ scenes: scenes(2), settings: DOODLE });
    expect(plan.beats).toHaveLength(4);
    expect(plan.beats.filter((beat) => beat.sceneIdx === 0)).toHaveLength(2);
    expect(plan.beats.filter((beat) => beat.sceneIdx === 1)).toHaveLength(2);
    expect(plan.pictureCount).toBe(4);
    expect(plan.durationSec).toBeCloseTo(8, 2);
    expect(plan.transitionSec).toBe(0);
    expect(plan.warnings).toEqual([]);
    expect(DOODLE_SECONDS_PER_PICTURE).toBe(2);
  });

  it('uses a crossfade when hard cuts are off', () => {
    const plan = planDoodle({ scenes: scenes(1), settings: { ...DOODLE, hardCuts: false } });
    expect(plan.transitionSec).toBe(0.25);
    expect(plan.warnings[0]).toContain('hard cuts');
  });

  it('draws a text card only on the first beat of each scene', () => {
    const plan = planDoodle({ scenes: scenes(2), settings: DOODLE });
    expect(plan.beats[0].card).toBe('A short sentence here');
    expect(plan.beats[1].card).toBeNull();
    expect(plan.beats[2].card).toBe('A short sentence here');
    expect(plan.beats[3].card).toBeNull();

    const noCards = planDoodle({ scenes: scenes(1), settings: { ...DOODLE, textCards: false } });
    expect(noCards.beats.every((beat) => beat.card === null)).toBe(true);
  });

  it('handles an empty narration and an empty scene list', () => {
    const empty = planDoodle({
      scenes: [{ idx: 0, chapter: 'Opening', narration: '', imgPrompt: '', estDurationSec: 2 }],
      settings: DOODLE,
    });
    expect(empty.beats[0].text).toBe('Opening');
    expect(planDoodle({ scenes: [], settings: DOODLE }).beats).toEqual([]);
    expect(planDoodle({ scenes: [], settings: DOODLE }).warnings).toContain('There is no narration to illustrate yet.');
  });

  it('clamps the picture interval and uses the chosen drawing style', () => {
    const fast = planDoodle({ scenes: scenes(1), settings: { ...DOODLE, secondsPerPicture: 0 } });
    expect(fast.beats.length).toBeGreaterThan(0);
    const slow = planDoodle({ scenes: scenes(1), settings: { ...DOODLE, secondsPerPicture: 999 } });
    expect(slow.beats).toHaveLength(1);
    expect(
      planDoodle({ scenes: scenes(1), settings: { ...DOODLE, style: 'zany' as DoodleSettings['style'] } }).beats[0]
        .picturePrompt,
    ).toContain('marker lines');
    expect(doodlePicturePrompt('a gear turning', 'whiteboard sketch')).toContain('whiteboard sketch');
  });

  it('warns on a very large picture count', () => {
    const many = Array.from({ length: 250 }, (_, idx) => ({ ...scenes(1)[0], idx, estDurationSec: 4 }));
    const plan = planDoodle({ scenes: many, settings: DOODLE });
    expect(plan.beats.length).toBeGreaterThan(400);
    expect(plan.warnings.some((warning) => warning.includes('Over 400 pictures'))).toBe(true);
  });

  it('reduces card text to a short readable clause', () => {
    expect(shortCard('  This is the first idea, and then a second idea.  ')).toBe('This is the first idea');
    expect(shortCard('')).toBe('');
  });
});

describe('trailer planner', () => {
  it('builds one independent cut per requested aspect', () => {
    const plan = planTrailer({ title: 'The Harbor', thumbnail: 'a lighthouse', scenes: scenes(12), settings: TRAILER });
    expect(plan.hook).toBeTruthy();
    expect(plan.cuts).toHaveLength(2);
    expect(plan.cuts[0].aspect).toBe('16:9');
    expect(plan.cuts[1].aspect).toBe('9:16');
    expect(plan.cuts[0].width).toBe(1920);
    expect(plan.cuts[0].height).toBe(1080);
    expect(plan.cuts[1].width).toBe(1080);
    expect(plan.cuts[1].height).toBe(1920);
    expect(plan.cuts[0].beats).not.toBe(plan.cuts[1].beats);
    expect(plan.cuts[0].beats.map((beat) => beat.text)).toEqual(plan.cuts[1].beats.map((beat) => beat.text));
  });

  it('starts with the hook, then the title card, highlights and end card', () => {
    const plan = planTrailer({
      title: 'The Harbor',
      thumbnail: 'a lighthouse',
      scenes: scenes(12),
      settings: TRAILER,
    });
    const kinds = plan.cuts[0].beats.map((beat) => beat.kind);
    expect(kinds[0]).toBe('hook');
    expect(kinds[1]).toBe('title');
    expect(kinds).toContain('highlight');
    expect(kinds.at(-1)).toBe('end');
    expect(plan.cuts[0].beats[0].text).toBe(plan.hook);
    expect(plan.cuts[0].beats[1].text).toBe('The Harbor');
    expect(plan.cuts[0].beats[1].picturePrompt).toBe('a lighthouse');
    expect(plan.cuts[0].beats.at(-1)?.text).toBe('Watch the full video');
  });

  it('lands close to the target length', () => {
    const plan = planTrailer({
      title: 'T',
      thumbnail: '',
      scenes: scenes(20),
      settings: { ...TRAILER, targetSec: 40 },
    });
    expect(plan.cuts[0].durationSec).toBeGreaterThanOrEqual(35);
    expect(plan.cuts[0].durationSec).toBeLessThanOrEqual(42);
    expect(plan.warnings).toEqual([]);
  });

  it('spreads highlights across the story', () => {
    const many = scenes(40).map((scene, idx) => ({
      ...scene,
      narration: 'Scene ' + idx + ' is very different from the others.',
    }));
    const plan = planTrailer({ title: 'T', thumbnail: '', scenes: many, settings: TRAILER });
    const highlights = plan.cuts[0].beats.filter((beat) => beat.kind === 'highlight');
    expect(highlights.length).toBeGreaterThan(1);
    expect(highlights[0].sceneIdx).not.toBe(highlights[highlights.length - 1].sceneIdx);
  });

  it('warns for empty scenes and an empty aspect list', () => {
    const plan = planTrailer({
      title: 'T',
      thumbnail: '',
      scenes: [],
      settings: { ...TRAILER, aspects: [], includeTitleCard: false, includeEndCard: false },
    });
    expect(plan.warnings).toContain('There are no scenes yet, so the trailer can only show cards.');
    expect(plan.warnings).toContain('Pick at least one shape: 16:9, 9:16 or both.');
    expect(plan.cuts[0].aspect).toBe('16:9');
  });

  it('omits cards when they are switched off', () => {
    const plan = planTrailer({
      title: 'T',
      thumbnail: '',
      scenes: scenes(8),
      settings: { ...TRAILER, includeTitleCard: false, includeEndCard: false },
    });
    expect(plan.cuts[0].beats.some((beat) => beat.kind === 'title')).toBe(false);
    expect(plan.cuts[0].beats.some((beat) => beat.kind === 'end')).toBe(false);
  });
});

describe('format scenes', () => {
  it('turns each rhyme beat into an ordinary scene', () => {
    const plan = planRhyme({ lyrics: LYRICS });
    const result = rhymeScenes(plan);
    expect(result).toHaveLength(2);
    expect(result[0].idx).toBe(0);
    expect(result[0].chapter).toBe('Verse 1');
    expect(result[0].narration).toContain('Twinkle');
    expect(result[0].imgPrompt).toBe(plan.beats[0].picturePrompt);
    expect(result[0].durationSec).toBe(plan.beats[0].durationSec);
  });

  it('keeps the doodle card text on the scene', () => {
    const plan = planDoodle({ scenes: scenes(1), settings: DOODLE });
    const result = doodleScenes(plan);
    expect(result[0].card).toBe(plan.beats[0].card);
    expect(result[0].chapter).toBe('Beat 1');
    expect(result[0].narration).toBe(plan.beats[0].text);
  });

  it('turns a trailer cut into scenes in its own order', () => {
    const plan = planTrailer({ title: 'T', thumbnail: '', scenes: scenes(10), settings: TRAILER });
    const result = trailerScenes(plan.cuts[1]);
    expect(result).toHaveLength(plan.cuts[1].beats.length);
    expect(result[0].chapter).toBe('hook');
    expect(result[0].idx).toBe(0);
  });
});

describe('AI writers', () => {
  it('strips fences and section labels from a lyrics answer', () => {
    expect(cleanLyrics('```\n[Verse]\nOne\nTwo\n```')).toBe('One\nTwo');
    expect(cleanLyrics('One\n\n\n\nTwo')).toBe('One\n\nTwo');
  });

  it('prices the same request the writer sends', () => {
    const request = rhymeRequest({ topic: 'cats', minutes: 2, tone: 'silly', linesPerPicture: 2 });
    expect(request.kind).toBe('llm');
    expect(request.messages[1].content).toContain('cats');
  });

  it('writes lyrics then plans them deterministically', async () => {
    const router = routerReturning('```\n[Verse]\nTwinkle little star\nHow I wonder what you are\n```');
    const result = await writeRhyme(router, {
      projectId: 'p1',
      topic: 'stars',
      minutes: 1,
      tone: 'gentle',
      linesPerPicture: 2 as RhymeLinesPerPicture,
    });
    expect(result.lyrics).toBe('Twinkle little star\nHow I wonder what you are');
    expect(result.plan.beats).toHaveLength(1);
    expect(result.plan.settings.karaoke).toBe(true);
    expect(result.call.provider).toBe('openrouter');
    expect(result.call.cost.actual).toBe(0.01);
  });

  it('rejects an empty lyrics answer instead of reporting a false success', async () => {
    await expect(
      writeRhyme(routerReturning('```\n[Chorus]\n```'), {
        projectId: 'p1',
        topic: 'stars',
        minutes: 1,
        tone: 'gentle',
        linesPerPicture: 2,
      }),
    ).rejects.toThrow(/no lyrics/);
  });

  it('writes an explainer and derives the doodle plan from the same text', async () => {
    const router = routerReturning('```\n[IMG: a gear]\nA gear turns slowly.\n```');
    const result = await writeExplainer(router, {
      projectId: 'p1',
      topic: 'gears',
      minutes: 1,
      tone: 'clear',
      settings: DOODLE,
      scenes: scenes(1),
    });
    expect(result.script).toContain('A gear turns slowly.');
    expect(result.plan.beats).toHaveLength(2);
    expect(result.call.provider).toBe('openrouter');
  });

  it('rejects an empty explainer answer', async () => {
    await expect(
      writeExplainer(routerReturning(''), {
        projectId: 'p1',
        topic: 'gears',
        minutes: 1,
        tone: 'clear',
        settings: DOODLE,
        scenes: scenes(1),
      }),
    ).rejects.toThrow(/empty script/);
  });
});

describe('format plan store', () => {
  function dbStore() {
    const db = openDatabase(':memory:');
    migrate(db, MIGRATIONS);
    return new FormatPlanStore(db);
  }

  it('saves and reads one plan per format', () => {
    const store = dbStore();
    store.save('p1', 'rhyme', { beats: [1] }, 1);
    store.save('p1', 'doodle', { beats: [2] }, 2);
    expect(store.get('p1', 'rhyme')).toEqual({ beats: [1] });
    expect(store.get('p1', 'doodle')).toEqual({ beats: [2] });
    expect(store.get('p1', 'trailer')).toBeNull();
  });

  it('replaces a plan for the same project and format', () => {
    const store = dbStore();
    store.save('p1', 'rhyme', { version: 1 }, 1);
    store.save('p1', 'rhyme', { version: 2 }, 2);
    expect(store.get('p1', 'rhyme')).toEqual({ version: 2 });
  });

  it('removes one format or every plan for a project', () => {
    const store = dbStore();
    store.save('p1', 'rhyme', { v: 1 }, 1);
    store.save('p1', 'doodle', { v: 1 }, 1);
    store.remove('p1', 'rhyme');
    expect(store.get('p1', 'rhyme')).toBeNull();
    expect(store.get('p1', 'doodle')).toEqual({ v: 1 });
    store.remove('p1');
    expect(store.get('p1', 'doodle')).toBeNull();
  });
});
