import { describe, expect, it } from 'vitest';
import { concatWav, parseWav, pcmToWav, wavDurationSec } from '../../src/core/audio/wav';
import { mp3DurationSec } from '../../src/core/audio/mp3';
import { buildSrt, groupWordsIntoCues, toSrtTime } from '../../src/core/audio/srt';
import { parseWhisperJson, transcribeAudio, WhisperUnavailableError } from '../../src/core/audio/whisper';
import { audioDurationSec, guessAudioMime } from '../../src/core/audio';

function wav(seconds: number, sampleRate = 24000): Uint8Array {
  const samples = Math.round(seconds * sampleRate);
  return pcmToWav(new Uint8Array(samples * 2), sampleRate, 1, 16);
}

/** Ten 128 kbps / 44.1 kHz Layer III frames. */
function mp3(frames = 10): Uint8Array {
  const frameLength = Math.floor((144 * 128000) / 44100);
  const out = new Uint8Array(frameLength * frames);
  for (let i = 0; i < frames; i++) {
    const offset = i * frameLength;
    out[offset] = 0xff;
    out[offset + 1] = 0xfb;
    out[offset + 2] = 0x90;
    out[offset + 3] = 0x64;
  }
  return out;
}

describe('wav', () => {
  it('reads the exact duration from the header', () => {
    const info = parseWav(wav(2.5));
    expect(info).not.toBeNull();
    expect(info?.sampleRate).toBe(24000);
    expect(info?.channels).toBe(1);
    expect(wavDurationSec(wav(2.5))).toBeCloseTo(2.5, 2);
  });

  it('wraps raw PCM and rejects non-wav data', () => {
    const wrapped = pcmToWav(new Uint8Array(4800), 24000, 1, 16);
    expect(wrapped.length).toBe(44 + 4800);
    expect(parseWav(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it('concatenates same-format files and refuses mixed formats', () => {
    const joined = concatWav([wav(1), wav(2)]);
    expect(joined).not.toBeNull();
    expect(wavDurationSec(joined as Uint8Array)).toBeCloseTo(3, 1);

    expect(concatWav([wav(1, 24000), wav(1, 16000)])).toBeNull();
    expect(concatWav([mp3(2)])).toBeNull();
  });
});

describe('mp3', () => {
  it('walks frames to measure duration', () => {
    const frames = 10;
    const duration = mp3DurationSec(mp3(frames));
    expect(duration).toBeCloseTo((frames * 1152) / 44100, 3);
  });

  it('returns null when there are no frames', () => {
    expect(mp3DurationSec(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(mp3DurationSec(new TextEncoder().encode('{"error":"nope"}'))).toBeNull();
  });

  it('skips an ID3v2 tag', () => {
    const tag = new Uint8Array(10);
    tag.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 10]);
    const withTag = new Uint8Array(tag.length + 10 + mp3(5).length);
    withTag.set(tag, 0);
    withTag.set(new Uint8Array(10), 10);
    withTag.set(mp3(5), 20);
    expect(mp3DurationSec(withTag)).toBeCloseTo((5 * 1152) / 44100, 3);
  });

  it('detects container type from bytes', () => {
    expect(guessAudioMime(wav(0.1))).toBe('audio/wav');
    expect(guessAudioMime(mp3(1))).toBe('audio/mpeg');
    expect(audioDurationSec(wav(1))).toBeCloseTo(1, 1);
  });
});

describe('srt', () => {
  const words = [
    { text: 'The', start: 0, end: 0.2 },
    { text: 'lantern', start: 0.2, end: 0.6 },
    { text: 'went', start: 0.6, end: 0.8 },
    { text: 'out.', start: 0.8, end: 1.1 },
    { text: 'Nobody', start: 1.2, end: 1.6 },
    { text: 'moved.', start: 1.6, end: 2.0 },
  ];

  it('groups words into cues and formats SRT times', () => {
    const cues = groupWordsIntoCues(words);
    expect(cues.length).toBeGreaterThan(0);
    expect(cues[0].text).toContain('lantern');
    expect(toSrtTime(0)).toBe('00:00:00,000');
    expect(toSrtTime(65.5)).toBe('00:01:05,500');
    expect(toSrtTime(3661.25)).toBe('01:01:01,250');

    const srt = buildSrt(cues);
    expect(srt.startsWith('1\n00:00:00,000 --> ')).toBe(true);
    expect(srt).toContain('The lantern');
  });

  it('breaks on long pauses and cue length limits', () => {
    const long = [
      { text: 'a'.repeat(30), start: 0, end: 1 },
      { text: 'b'.repeat(30), start: 1, end: 2 },
      { text: 'c', start: 10, end: 10.2 },
    ];
    const cues = groupWordsIntoCues(long);
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues[cues.length - 1].start).toBe(10);
  });
});

describe('whisper json', () => {
  it('parses token-level timestamps from the full JSON', () => {
    const result = parseWhisperJson({
      transcription: [
        {
          text: ' Hello world',
          timestamps: { from: '00:00:00,000', to: '00:00:02,000' },
          tokens: [
            { text: ' Hello', timestamps: { from: '00:00:00,000', to: '00:00:01,000' } },
            { text: ' world', timestamps: { from: '00:00:01,000', to: '00:00:02,000' } },
            { text: '[BLANK_AUDIO]', timestamps: { from: '00:00:02,000', to: '00:00:02,100' } },
          ],
        },
      ],
    });
    expect(result.words.map((word) => word.text)).toEqual(['Hello', 'world']);
    expect(result.words[1].start).toBeCloseTo(1, 3);
  });

  it('accepts offsets in milliseconds and plain word lists', () => {
    const ms = parseWhisperJson({
      transcription: [
        { text: 'one two', offsets: { from: 0, to: 2000 }, tokens: [{ text: 'one', offsets: { from: 0, to: 1000 } }] },
      ],
    });
    expect(ms.words[0]).toMatchObject({ text: 'one' });
    expect(ms.words[0].start).toBeCloseTo(0, 3);

    const plain = parseWhisperJson({ words: [{ word: 'hi', start: 5, end: 6 }] });
    expect(plain.words).toEqual([{ text: 'hi', start: 5, end: 6 }]);
  });

  it('spreads segment text when tokens are missing', () => {
    const result = parseWhisperJson({
      segments: [{ start: 0, end: 4, text: 'four words here now' }],
    });
    expect(result.words).toHaveLength(4);
    expect(result.words[3].end).toBeCloseTo(4, 5);
  });

  it('runs the binary and reads its json', async () => {
    const calls: { file: string; args: string[] }[] = [];
    const result = await transcribeAudio('/tmp/scene.wav', {
      binPath: '/bin/whisper-cli',
      modelPath: '/models/base.bin',
      outputBase: '/tmp/out',
      exec: async (file, args) => {
        calls.push({ file, args });
        return { code: 0, stdout: '', stderr: '' };
      },
      readFile: async () =>
        JSON.stringify({
          transcription: [{ text: 'hi there', timestamps: { from: '00:00:00,000', to: '00:00:01,500' } }],
        }),
      exists: async () => true,
    });

    expect(result.words).toHaveLength(2);
    expect(calls[0].args).toContain('-ojf');
    expect(calls[0].args).toContain('/tmp/scene.wav');
  });

  it('fails clearly when the binary is missing', async () => {
    await expect(
      transcribeAudio('/tmp/a.wav', {
        binPath: '/bin/missing',
        modelPath: '/models/x.bin',
        outputBase: '/tmp/o',
        exec: async () => ({ code: 0, stdout: '', stderr: '' }),
        readFile: async () => '{}',
        exists: async (file) => file !== '/bin/missing',
      }),
    ).rejects.toBeInstanceOf(WhisperUnavailableError);
  });
});
