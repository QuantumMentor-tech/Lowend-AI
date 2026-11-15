import { describe, expect, it } from 'vitest';
import { diffLines, diffStats } from '../../src/core/diff';

describe('line diff', () => {
  it('reports no changes for identical text', () => {
    const diff = diffLines('a\nb\nc', 'a\nb\nc');
    expect(diff.every((l) => l.type === 'same')).toBe(true);
    expect(diffStats(diff)).toEqual({ added: 0, removed: 0, unchanged: 3 });
  });

  it('keeps the common prefix and suffix', () => {
    const diff = diffLines('a\nb\nc', 'a\nB\nc');
    expect(diff).toEqual([
      { type: 'same', text: 'a' },
      { type: 'del', text: 'b' },
      { type: 'add', text: 'B' },
      { type: 'same', text: 'c' },
    ]);
  });

  it('handles insertions and deletions', () => {
    const insertion = diffLines('a\nb', 'a\nx\nb');
    expect(insertion.filter((l) => l.type === 'add')).toEqual([{ type: 'add', text: 'x' }]);
    expect(insertion.filter((l) => l.type === 'del')).toHaveLength(0);

    const deletion = diffLines('a\nx\nb', 'a\nb');
    expect(deletion.filter((l) => l.type === 'del')).toEqual([{ type: 'del', text: 'x' }]);
    expect(deletion.filter((l) => l.type === 'add')).toHaveLength(0);
  });

  it('counts added and removed lines', () => {
    const stats = diffStats(diffLines('one\ntwo\nthree', 'one\nthree\nfour'));
    expect(stats.added).toBe(1);
    expect(stats.removed).toBe(1);
  });
});
