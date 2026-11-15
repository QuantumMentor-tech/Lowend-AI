import { describe, expect, it } from 'vitest';
import {
  deleteScene,
  mergeScenes,
  moveScene,
  parseDialogueText,
  parseScript,
  serializeScript,
  splitScene,
  updateScene,
} from '../../src/core/script';

const SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = old keeper]',
  '[CAST: Finn = a boy]',
  '[PLACE: Lighthouse = white tower]',
  '[PLACE: Harbor = small port]',
  '',
  '# Chapter 1',
  '[IMG: @Mara at the @Lighthouse]',
  'Mara climbed the stairs. Wind howled.',
  '@Mara: Another storm.',
  '[IMG: @Finn at the @Harbor]',
  'A boy waited.',
  '@Finn: Hello there friend.',
  '',
  '# Chapter 2',
  'Morning came.',
].join('\n');

const setup = () => {
  const p = parseScript(SCRIPT);
  return { p, ctx: { cast: p.cast, places: p.places }, scenes: p.scenes };
};

describe('storyboard scene operations', () => {
  it('splits at a cursor offset; dialogue stays with the first scene', () => {
    const { scenes, ctx } = setup();
    const offset = scenes[0].narration.indexOf('Wind');
    const out = splitScene(scenes, 0, ctx, offset);
    expect(out).toHaveLength(4);
    expect(out[0].narration).toBe('Mara climbed the stairs.');
    expect(out[1].narration).toBe('Wind howled.');
    expect(out[1].imgPrompt).toBe(scenes[0].imgPrompt);
    expect(out[1].chapter).toBe('Chapter 1');
    expect(out[0].dialogue).toHaveLength(1);
    expect(out[1].dialogue).toHaveLength(0);
    expect(out.map((s) => s.idx)).toEqual([0, 1, 2, 3]);
  });

  it('auto-splits at a sentence boundary when there is no offset', () => {
    const { scenes, ctx } = setup();
    const out = splitScene(scenes, 0, ctx);
    expect(out[0].narration).toBe('Mara climbed the stairs.');
    expect(out[1].narration).toBe('Wind howled.');
  });

  it('refuses to split a scene that is too short', () => {
    const { scenes, ctx } = setup();
    const one = updateScene(scenes, 2, { narration: 'Hello' }, ctx);
    expect(splitScene(one, 2, ctx)).toBe(one);
  });

  it('merges a scene with the next one', () => {
    const { scenes, ctx } = setup();
    const out = mergeScenes(scenes, 0, ctx);
    expect(out).toHaveLength(2);
    expect(out[0].narration).toBe('Mara climbed the stairs. Wind howled. A boy waited.');
    expect(out[0].imgPrompt).toBe('@Mara at the @Lighthouse');
    expect(out[0].characterIds).toEqual(['mara', 'finn']);
    expect(out[0].dialogue).toHaveLength(2);
    expect(out[0].placeId).toBe('lighthouse');
  });

  it('reorders scenes and recomputes idx and inherited places', () => {
    const { scenes, ctx } = setup();
    const out = moveScene(scenes, 0, 2, ctx);
    expect(out.map((s) => s.narration)).toEqual([
      'A boy waited.',
      'Morning came.',
      'Mara climbed the stairs. Wind howled.',
    ]);
    expect(out.map((s) => s.idx)).toEqual([0, 1, 2]);
    expect(out[1].placeId).toBe('harbor');
  });

  it('edits text and recomputes duration, characters and place', () => {
    const { scenes, ctx } = setup();
    const out = updateScene(
      scenes,
      2,
      { imgPrompt: '@Finn in the @Lighthouse', narration: 'One two three four five.' },
      ctx,
    );
    expect(out[2].characterIds).toEqual(['finn']);
    expect(out[2].placeId).toBe('lighthouse');
    expect(out[2].estDurationSec).toBe(2);
  });

  it('edits dialogue and resolves speakers', () => {
    const { scenes, ctx } = setup();
    const out = updateScene(scenes, 2, { dialogue: parseDialogueText('Finn: Hi!\nStranger: Who?') }, ctx);
    expect(out[2].dialogue.map((d) => d.speakerId)).toEqual(['finn', null]);
  });

  it('deletes a scene', () => {
    const { scenes, ctx } = setup();
    expect(deleteScene(scenes, 1, ctx).map((s) => s.idx)).toEqual([0, 1]);
  });

  it('ignores out-of-range or invalid arguments', () => {
    const { scenes, ctx } = setup();
    expect(moveScene(scenes, 9, 0, ctx)).toBe(scenes);
    expect(mergeScenes(scenes, 2, ctx)).toBe(scenes);
    expect(splitScene(scenes, -1, ctx)).toBe(scenes);
    expect(updateScene(scenes, 5, { narration: 'x' }, ctx)).toBe(scenes);
    expect(deleteScene(scenes, 1.5, ctx)).toBe(scenes);
  });

  it('round-trips through serializeScript', () => {
    const { p, scenes } = setup();
    const text = serializeScript({ ...p, scenes });
    const again = parseScript(text);
    const shape = (xs: typeof scenes) =>
      xs.map((s) => ({
        chapter: s.chapter,
        narration: s.narration,
        imgPrompt: s.imgPrompt,
        placeId: s.placeId,
        characterIds: s.characterIds,
        dialogue: s.dialogue.map((d) => [d.speaker, d.text]),
        est: s.estDurationSec,
      }));
    expect(shape(again.scenes)).toEqual(shape(scenes));
    expect(again.title).toBe('The Lantern');
    expect(again.cast.map((c) => c.name)).toEqual(['Mara', 'Finn']);
  });

  it('parses the storyboard dialogue text format', () => {
    expect(parseDialogueText('@Mara: Hi\n\nnot a line\nFinn：Hello: world')).toEqual([
      { speaker: 'Mara', text: 'Hi' },
      { speaker: 'Finn', text: 'Hello: world' },
    ]);
  });
});
