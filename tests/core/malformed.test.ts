import { describe, expect, it } from 'vitest';
import { parseScript, runDoctor } from '../../src/core/script';

const MALFORMED: string[] = [
  '',
  '   \n\n  ',
  '[',
  ']',
  '[]',
  '[IMG',
  '[IMG:',
  '[IMG: ]',
  '[TITLE]',
  '[TITLE:',
  '[CAST: = no name]',
  '[CAST:]',
  '[CAST: A = B = C]',
  '[PLACE: @@ = x]',
  '@',
  '@:',
  '@Name:',
  '@Name :   ',
  ': stray colon',
  '#',
  '# ',
  '####### deep heading',
  '[IMG: @]',
  '[IMG: @@@ @ @1 @_x @é]',
  '[FOO: bar]',
  '[TITLE: a]\n[TITLE: b]\n[THUMBNAIL: ]',
  '[CAST: A = x]\n[CAST: a = y]',
  '\u0000\u0001 control chars',
  '😀 @😀: 😀',
  'x'.repeat(100000),
  Array.from({ length: 2000 }, () => '[IMG: a]').join('\n'),
  '@a: b\n'.repeat(5000),
  '[[[[[[[',
  '[IMG: a] trailing narration',
  '@A very long speaker name that exceeds forty chars definitely: hi',
  '\r\r\r\n\n\r',
  '﻿[TITLE: BOM]',
  '[CAST: Mara = x]\n@Mara：fullwidth colon line',
  '[IMG: [nested] brackets]]',
  '[IMG: @Mara@Mara@Mara] a@b.com',
  '[CAST: Mara = x]\n[CAST: Mara Jane = y]\n[IMG: @Mara Jane and @Mara]',
  '[title: lower case] [cast: a = b]',
  '[TITLE : spaced ]  extra [IMG : x ]',
  '\t\t# tabbed chapter\n\t[IMG: tabbed]\n\tnarration',
  '%$&*()_+{}|:"<>?~`',
  '\\\\ \\n \\u00 \\',
  '[CAST: ' + 'n'.repeat(5000) + ' = d]',
  // DSL-specific mess: tags, chapters, dialogue and narration mixed on one line.
  '[IMG: @Mara says hi] @Finn: stray dialogue',
  '#Chapter without a space\n[IMG: x]\nnarration',
  '[TITLE: a]]\ntrailing bracket',
  '[CAST: Mara = x]\n[CAST: MARA = y]',
  '[PLACE: = only a description]',
  '[IMG: @A @B @C]',
  '[IMG: @Mara, @Finn and @Lighthouse.]',
  '[TITLE: ]\n[THUMBNAIL: ]\n[IMG: ]',
  '\u2028line separator\u2029paragraph separator',
  'narration '.repeat(500),
  '[IMG: x]\n' + '@A: b\n'.repeat(3) + '# chapter at the end',
  '[[[ ]]]',
];

describe('parser robustness: malformed input never throws', () => {
  it('has at least 30 malformed cases', () => {
    expect(MALFORMED.length).toBeGreaterThanOrEqual(30);
  });

  it.each(MALFORMED.map((s, i) => [i, s]))('case %i', (_i, input) => {
    const parsed = parseScript(input);
    expect(Array.isArray(parsed.scenes)).toBe(true);
    expect(Array.isArray(parsed.diagnostics)).toBe(true);
    parsed.scenes.forEach((s, idx) => {
      expect(s.idx).toBe(idx);
      expect(Number.isFinite(s.estDurationSec)).toBe(true);
      expect(s.estDurationSec).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(s.characterIds)).toBe(true);
      expect(Array.isArray(s.dialogue)).toBe(true);
    });
    parsed.diagnostics.forEach((d) => {
      expect(Number.isInteger(d.line)).toBe(true);
      expect(d.line).toBeGreaterThanOrEqual(0);
    });
    const doc = runDoctor(input);
    expect(Array.isArray(doc.diagnostics)).toBe(true);
  });

  it('survives non-string input', () => {
    const weird: unknown[] = [
      null,
      undefined,
      42,
      true,
      {},
      [],
      Symbol('x'),
      {
        toString() {
          throw new Error('boom');
        },
      },
    ];
    for (const w of weird) {
      expect(() => parseScript(w)).not.toThrow();
      expect(() => runDoctor(w)).not.toThrow();
    }
    expect(parseScript(null).scenes).toEqual([]);
    expect(parseScript(undefined).scenes).toEqual([]);
    expect(
      parseScript({
        toString() {
          throw new Error('boom');
        },
      }).scenes,
    ).toEqual([]);
  });
});
