import { describe, expect, it } from 'vitest';
import { analyzeHook, firstSentence, openingText } from '../../src/core/hooks/analyze';
import { HOOK_WINDOW_SEC } from '../../src/shared/hooks';

describe('opening text', () => {
  it('skips structural lines and keeps the first spoken words', () => {
    const script = [
      '[TITLE: The Harbor]',
      '# Chapter One',
      '[IMG: a lighthouse]',
      'The lamp went out at midnight.',
      '@Mara: Nobody saw it happen.',
    ].join('\n');
    expect(openingText(script, 20)).toBe('The lamp went out at midnight. Nobody saw it happen.');
  });

  it('strips the speaker prefix from dialogue lines', () => {
    expect(openingText('@Mara: Hello there.', 10)).toBe('Hello there.');
  });

  it('caps the result at the word budget', () => {
    expect(openingText('one two three four five six', 3)).toBe('one two three');
    expect(openingText('   ', 5)).toBe('');
    expect(openingText(undefined as unknown as string, 5)).toBe('');
  });

  it('finds the first sentence with a terminator', () => {
    expect(firstSentence('Hello there. More text!')).toBe('Hello there.');
    expect(firstSentence('No terminator here')).toBe('No terminator here');
  });
});

describe('hook analysis', () => {
  it('is deterministic for the same input', () => {
    const input = { script: 'Why did the lighthouse go dark? Nobody knows.', title: 'The Harbor' };
    expect(analyzeHook(input)).toEqual(analyzeHook(input));
  });

  it('gives a strong score to a short question with a stake', () => {
    const result = analyzeHook({
      script: 'Why did the lighthouse go dark? Nobody knows the secret.',
      title: 'The Harbor',
    });
    const ids = result.signals.map((signal) => signal.id);
    expect(ids).toContain('question');
    expect(ids).toContain('stakes');
    expect(ids).toContain('curiosity');
    expect(ids).toContain('short-first-sentence');
    expect(result.verdict).toBe('strong');
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(result.advice).toContain('This opening does its job; keep it.');
  });

  it('penalises a weak opening', () => {
    const result = analyzeHook({ script: 'Hello everyone. The boat drifted out.', title: 'X' });
    const ids = result.signals.map((signal) => signal.id);
    expect(ids).toContain('weak-opener');
    expect(result.verdict).toBe('weak');
    expect(result.score).toBeLessThan(40);
    expect(result.advice).toContain('Cut the warm-up phrase and start on the image.');
  });

  it('flags a long first sentence as slow setup', () => {
    const long = Array.from({ length: 24 }, () => 'word').join(' ');
    const result = analyzeHook({ script: long + '. Something else happened.' });
    expect(result.signals.map((signal) => signal.id)).toContain('slow-setup');
    expect(result.advice).toContain('The first sentence is long; make it one short line.');
  });

  it('detects an abstract opener', () => {
    const result = analyzeHook({ script: 'There is a small boat on the water.' });
    expect(result.signals.map((signal) => signal.id)).toContain('abstract-opener');
    expect(result.advice).toContain('Open on something concrete instead of a statement.');
  });

  it('scores a second-person opening with a number and sensory detail', () => {
    const result = analyzeHook({ script: 'You have one chance. Cold rain hammered the door.' });
    const ids = result.signals.map((signal) => signal.id);
    expect(ids).toContain('second-person');
    expect(ids).toContain('number');
    expect(ids).toContain('sensory');
    expect(result.verdict).not.toBe('weak');
  });

  it('echoes the title when a long word appears in the opening', () => {
    const result = analyzeHook({ script: 'A lighthouse stood on the hill.', title: 'The Lighthouse' });
    const signal = result.signals.find((entry) => entry.id === 'title-echo');
    expect(signal?.evidence).toBe('lighthouse');
    expect(
      analyzeHook({ script: 'A boat stood on the hill.', title: 'X' }).signals.some((s) => s.id === 'title-echo'),
    ).toBe(false);
  });

  it('reports an empty opening without spinning on advice', () => {
    const result = analyzeHook({ script: '[TITLE: Nothing spoken]\n[IMG: a field]' });
    expect(result.opening).toBe('');
    expect(result.openingSec).toBe(0);
    expect(result.advice).toContain('There is no spoken opening yet: the hook cannot be judged.');
    expect(result.advice).toContain('Add a question, a stake or one sharp sensory detail.');
  });

  it('bounds the score to 0–100 and estimates the spoken seconds', () => {
    const result = analyzeHook({ script: 'Why? Run! Stop! Secret! Dark!' });
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.openingSec).toBeGreaterThan(0);
    expect(
      result.signals.every((signal) => typeof signal.labelKey === 'string' && signal.labelKey.startsWith('hooks.')),
    ).toBe(true);
    expect(HOOK_WINDOW_SEC).toBe(15);
  });
});
