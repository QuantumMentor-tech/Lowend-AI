import { describe, expect, it } from 'vitest';
import { parseScript } from '../../src/core/script';

const GOLDEN_1 = [
  '[TITLE: The Lantern]', // 1
  '[CAST: Mara = old keeper]', // 2
  '[CAST: Finn = a boy]', // 3
  '[PLACE: Lighthouse = white tower]', // 4
  '[PLACE: Harbor = small port]', // 5
  '', // 6
  '# Chapter 1', // 7
  '[IMG: @Mara at the @Lighthouse]', // 8
  'Mara climbed the stairs.', // 9
  'Wind howled.', // 10
  '@Mara: Another storm.', // 11
  '[IMG: @Finn at the @Harbor]', // 12
  'A boy waited.', // 13
  '@Finn: Hello there friend.', // 14
  '', // 15
  '# Chapter 2', // 16
  'Morning came.', // 17
].join('\n');

describe('golden: scene splitting', () => {
  it('splits on [IMG], tracks chapters, ids, place inheritance and duration', () => {
    const p = parseScript(GOLDEN_1);
    expect(p.title).toBe('The Lantern');
    expect(p.cast.map((c) => c.id)).toEqual(['mara', 'finn']);
    expect(p.places.map((c) => c.id)).toEqual(['lighthouse', 'harbor']);
    expect(p.diagnostics).toEqual([]);
    expect(p.scenes).toEqual([
      {
        idx: 0,
        chapter: 'Chapter 1',
        narration: 'Mara climbed the stairs. Wind howled.',
        imgPrompt: '@Mara at the @Lighthouse',
        placeId: 'lighthouse',
        characterIds: ['mara'],
        dialogue: [{ speakerId: 'mara', speaker: 'Mara', text: 'Another storm.', line: 11 }],
        estDurationSec: 3.2,
        startLine: 8,
        endLine: 11,
      },
      {
        idx: 1,
        chapter: 'Chapter 1',
        narration: 'A boy waited.',
        imgPrompt: '@Finn at the @Harbor',
        placeId: 'harbor',
        characterIds: ['finn'],
        dialogue: [{ speakerId: 'finn', speaker: 'Finn', text: 'Hello there friend.', line: 14 }],
        estDurationSec: 2.4,
        startLine: 12,
        endLine: 14,
      },
      {
        idx: 2,
        chapter: 'Chapter 2',
        narration: 'Morning came.',
        imgPrompt: '',
        placeId: 'harbor',
        characterIds: [],
        dialogue: [],
        estDurationSec: 0.8,
        startLine: 17,
        endLine: 17,
      },
    ]);
    expect(p.wordCount).toBe(16);
    expect(p.totalDurationSec).toBe(6.4);
  });

  it('handles CRLF, implicit first scene, blank lines, and consecutive [IMG] lines', () => {
    const text = 'Intro narration here.\r\n\r\nMore intro.\r\n[IMG: first]\r\n[IMG: second]\r\nText.';
    const p = parseScript(text);
    expect(p.scenes.map((s) => [s.narration, s.imgPrompt])).toEqual([
      ['Intro narration here. More intro.', ''],
      ['', 'first'],
      ['Text.', 'second'],
    ]);
  });

  it('resolves multi-word names and possessives', () => {
    const p = parseScript("[CAST: Captain Jo = a sailor]\n[IMG: @Captain Jo's boat]\n@Captain Jo: Ahoy there.");
    expect(p.scenes).toHaveLength(1);
    expect(p.scenes[0].characterIds).toEqual(['captain-jo']);
    expect(p.scenes[0].dialogue[0].speakerId).toBe('captain-jo');
  });

  it('estimates duration at 150 words per minute (2.5 words per second)', () => {
    const words = Array.from({ length: 150 }, () => 'word').join(' ');
    const p = parseScript(`[IMG: x]\n${words}`);
    expect(p.scenes[0].estDurationSec).toBe(60);
  });

  it('parses the documented format end to end (title, cast, places, chapters, dialogue)', () => {
    const p = parseScript(
      [
        '[TITLE: The Quiet Lighthouse]',
        '[THUMBNAIL: A lamp in the fog]',
        '[CAST: Mara = a woman in her sixties with a grey braid and a yellow raincoat]',
        '[CAST: Finn = a curious nine year old with red boots]',
        '[PLACE: Lighthouse = a white stone tower on a cliff]',
        '# Chapter 1: The Storm',
        '[IMG: Wide shot of @Lighthouse under dark clouds, @Mara climbing the stairs]',
        'Every evening Mara climbed the long stairs to light the lamp.',
        '@Mara: Another night, another storm.',
        '# Chapter 2: The Boy',
        '[IMG: Close up of @Finn at the door, rain on his coat]',
        'Far below, a small boy knocked on the heavy door.',
        '@Finn: Please, can I wait inside?',
      ].join('\n'),
    );

    expect(p.title).toBe('The Quiet Lighthouse');
    expect(p.thumbnail).toBe('A lamp in the fog');
    expect(p.cast.map((c) => c.name)).toEqual(['Mara', 'Finn']);
    expect(p.places.map((pl) => pl.name)).toEqual(['Lighthouse']);

    expect(p.scenes).toHaveLength(2);
    expect(p.scenes[0]).toMatchObject({
      idx: 0,
      chapter: 'Chapter 1: The Storm',
      narration: 'Every evening Mara climbed the long stairs to light the lamp.',
      imgPrompt: 'Wide shot of @Lighthouse under dark clouds, @Mara climbing the stairs',
      placeId: 'lighthouse',
      characterIds: ['mara'],
      estDurationSec: 6,
    });
    expect(p.scenes[0].dialogue).toHaveLength(1);
    expect(p.scenes[0].dialogue[0]).toMatchObject({
      speaker: 'Mara',
      speakerId: 'mara',
      text: 'Another night, another storm.',
    });

    expect(p.scenes[1].chapter).toBe('Chapter 2: The Boy');
    expect(p.scenes[1].placeId).toBe('lighthouse'); // inherited from the previous scene
    expect(p.scenes[1].characterIds).toEqual(['finn']);
    expect(p.diagnostics).toEqual([]);
    // 11 narration + 4 dialogue and 10 narration + 5 dialogue words, at 150 wpm
    expect(p.wordCount).toBe(30);
    expect(p.totalDurationSec).toBe(12);
  });

  it('does not treat e-mail addresses as mentions', () => {
    const p = parseScript('[CAST: Mara = x]\n[IMG: contact a@Mara.com]\nHi.');
    expect(p.scenes[0].characterIds).toEqual([]);
  });
});
