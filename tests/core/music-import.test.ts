import { describe, expect, it } from 'vitest';
import {
  MAX_IMPORT_BYTES,
  baseName,
  isAudioFile,
  planImport,
  safeFileName,
} from '../../src/core/music/import';

describe('music import planning', () => {
  it('keeps the extension and files the copy under music/', () => {
    const result = planImport({ path: 'C:\\Users\\me\\Downloads\\Night Drive.MP3' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan).toMatchObject({
      kind: 'music',
      relative: 'music/Night Drive.MP3',
      id: 'local/music/Night Drive',
      title: 'Night Drive',
    });
  });

  it('files an effect under sfx/ when asked', () => {
    const result = planImport({ path: '/home/me/clap.wav', kind: 'sfx' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.relative).toBe('sfx/clap.wav');
    expect(result.plan.kind).toBe('sfx');
  });

  it('rejects a non-audio file and an oversized one', () => {
    expect(planImport({ path: 'notes.txt' })).toEqual({
      ok: false,
      error: 'Choose an MP3, WAV, OGG, M4A, FLAC or AAC file.',
    });
    const big = planImport({ path: 'long.mp3', sizeBytes: MAX_IMPORT_BYTES + 1 });
    expect(big.ok).toBe(false);
    if (big.ok) return;
    expect(big.error).toContain('200 MB');
  });

  it('strips characters that are illegal in a file name', () => {
    expect(safeFileName('a:b*c?d"e<f>g|h.mp3')).toBe('a-b-c-d-e-f-g-h.mp3');
    expect(safeFileName('   ')).toBe('audio');
    expect(safeFileName('..hidden.mp3')).toBe('hidden.mp3');
  });

  it('recognises the supported extensions case-insensitively', () => {
    expect(isAudioFile('a.FLAC')).toBe(true);
    expect(isAudioFile('a.m4a')).toBe(true);
    expect(isAudioFile('a.mp4')).toBe(false);
    expect(baseName('C:/x/y.mp3')).toBe('y.mp3');
    expect(baseName('/x/y.mp3')).toBe('y.mp3');
  });

  it('uses an explicit title when one is supplied', () => {
    const result = planImport({ path: 'track01.mp3', title: 'Chapter one' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.title).toBe('Chapter one');
  });
});
