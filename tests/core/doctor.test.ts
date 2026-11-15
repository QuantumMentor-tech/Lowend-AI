import { describe, expect, it } from 'vitest';
import { applyFix, runDoctor } from '../../src/core/script';
import type { Diagnostic } from '../../src/core/script';

const codes = (ds: Diagnostic[]) => ds.map((d) => d.code);
const find = (ds: Diagnostic[], code: string) => ds.find((d) => d.code === code);

describe('Script Doctor', () => {
  it('flags missing cast and place descriptions with line numbers', () => {
    const { diagnostics } = runDoctor('[TITLE: T]\n[CAST: A]\n[PLACE: P = ]\n[IMG: x]\nhello');
    expect(find(diagnostics, 'missing-cast-description')).toMatchObject({ line: 2, detail: 'A' });
    expect(find(diagnostics, 'missing-place-description')).toMatchObject({ line: 3, detail: 'P' });
  });

  it('flags unknown @names and offers a typo fix that clears the problem', () => {
    const text = '[TITLE: T]\n[CAST: Mara = x]\n[IMG: @Maraa walks]\nHi.';
    const d = find(runDoctor(text).diagnostics, 'unknown-name')!;
    expect(d.line).toBe(3);
    expect(d.detail).toBe('Maraa');
    const fix = d.fixes!.find((f) => f.label.includes('@Mara'))!;
    const next = applyFix(text, fix);
    expect(next).toContain('[IMG: @Mara walks]');
    expect(codes(runDoctor(next).diagnostics)).not.toContain('unknown-name');
  });

  it('offers to add an unknown dialogue speaker to the cast', () => {
    const text = '[TITLE: T]\n[IMG: x]\n@Zed: Hello there.';
    const d = find(runDoctor(text).diagnostics, 'unknown-name')!;
    expect(d.detail).toBe('Zed');
    const next = applyFix(
      text,
      d.fixes!.find((f) => f.label.includes('CAST'))!,
    );
    expect(next.split('\n')[0]).toBe('[CAST: Zed = ]');
    const after = runDoctor(next).diagnostics;
    expect(codes(after)).not.toContain('unknown-name');
    expect(codes(after)).toContain('missing-cast-description');
  });

  it('fixes a tag with a missing closing bracket', () => {
    const text = '[TITLE: Hello\n[IMG: x]\nWords.';
    const d = find(runDoctor(text).diagnostics, 'malformed-tag')!;
    expect(d.line).toBe(1);
    const next = applyFix(text, d.fixes![0]);
    expect(next.split('\n')[0]).toBe('[TITLE: Hello]');
    expect(runDoctor(next).parsed.title).toBe('Hello');
  });

  it('fixes a tag with a missing colon', () => {
    const text = '[TITLE My Story]\n[IMG: x]\nWords.';
    const d = find(runDoctor(text).diagnostics, 'malformed-tag')!;
    expect(applyFix(text, d.fixes![0]).split('\n')[0]).toBe('[TITLE: My Story]');
  });

  it('flags trailing text after a tag and can move it to its own line', () => {
    const text = '[TITLE: T]\n[IMG: a] trailing words here\n';
    const d = find(runDoctor(text).diagnostics, 'trailing-text')!;
    const next = applyFix(text, d.fixes![0]);
    expect(next.split('\n').slice(1, 3)).toEqual(['[IMG: a]', 'trailing words here']);
  });

  it('flags unknown and duplicate tags', () => {
    const { diagnostics } = runDoctor('[TITLE: a]\n[TITLE: b]\n[FOO: x]');
    expect(codes(diagnostics)).toContain('duplicate-tag');
    expect(codes(diagnostics)).toContain('unknown-tag');
  });

  it('flags scenes over 25 s and offers a split between lines', () => {
    const line = Array.from({ length: 40 }, () => 'word').join(' '); // 16 s each
    const text = `[TITLE: T]\n[IMG: big scene]\n${line}\n${line}`;
    const d = find(runDoctor(text).diagnostics, 'scene-too-long')!;
    expect(d.line).toBe(2);
    expect(d.fixes).toHaveLength(1);
    const next = applyFix(text, d.fixes![0]);
    const after = runDoctor(next);
    expect(after.parsed.scenes).toHaveLength(2);
    expect(codes(after.diagnostics)).not.toContain('scene-too-long');
  });

  it('does not offer a split fix when there is a single long line', () => {
    const line = Array.from({ length: 80 }, () => 'word').join(' ');
    const d = find(runDoctor(`[TITLE: T]\n[IMG: x]\n${line}`).diagnostics, 'scene-too-long')!;
    expect(d.fixes).toEqual([]);
  });

  it('flags empty narration and can remove the empty scene', () => {
    const text = '[TITLE: T]\n[IMG: empty one]\n[IMG: real]\nSome words.';
    const d = find(runDoctor(text).diagnostics, 'empty-narration')!;
    expect(d.line).toBe(2);
    const next = applyFix(text, d.fixes![0]);
    const after = runDoctor(next);
    expect(after.parsed.scenes).toHaveLength(1);
    expect(codes(after.diagnostics)).not.toContain('empty-narration');
  });

  it('does not flag a scene whose voice is dialogue only', () => {
    const { diagnostics } = runDoctor('[TITLE: T]\n[CAST: A = x]\n[IMG: @A]\n@A: Hi there.');
    expect(codes(diagnostics)).not.toContain('empty-narration');
  });

  it('reports a clean script with no diagnostics', () => {
    const text = '[TITLE: T]\n[CAST: A = x]\n[PLACE: P = y]\n[IMG: @A in @P]\nShort scene.\n@A: Hello.';
    expect(runDoctor(text).diagnostics).toEqual([]);
  });

  it('applyFix never mutates other lines', () => {
    const text = 'a\nb\nc';
    const next = applyFix(text, { id: 'x', label: 'x', edits: [{ type: 'replaceLine', line: 2, text: 'B' }] });
    expect(next).toBe('a\nB\nc');
  });
});
