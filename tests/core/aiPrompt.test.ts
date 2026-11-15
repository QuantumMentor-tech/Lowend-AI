import { describe, expect, it } from 'vitest';
import { buildAiPrompt, runDoctor } from '../../src/core/script';

describe('AI prompt builder', () => {
  it('single variant has the format spec and an example that is itself a clean script', () => {
    const prompt = buildAiPrompt({ variant: 'single', presetId: 'story', topic: 'a lighthouse keeper' });
    expect(prompt).toContain('[CAST: Name = ');
    expect(prompt).toContain('@Name: a line of spoken dialogue');
    expect(prompt).toContain('TOPIC: a lighthouse keeper');
    expect(prompt).toContain('about 8 minute(s)');
    const example = prompt.split('EXAMPLE:\n')[1];
    expect(runDoctor(example).diagnostics).toEqual([]);
  });

  it('season variant asks for a cast block and a script block, and both examples work together', () => {
    const prompt = buildAiPrompt({ variant: 'season', presetId: 'horror' });
    expect(prompt).toContain('BLOCK 1');
    expect(prompt).toContain('BLOCK 2');
    expect(prompt).toContain('[describe your idea here]');
    const bible = prompt.split('EXAMPLE OF BLOCK 1 (season bible):\n')[1].split('\n\n')[0];
    const episode = prompt.split('EXAMPLE OF BLOCK 2 (episode script, uses only names from Block 1):\n')[1];
    const result = runDoctor(`${bible}\n${episode}`);
    expect(result.diagnostics).toEqual([]);
    expect(result.parsed.cast).toHaveLength(2);
    expect(result.parsed.places).toHaveLength(2);
  });

  it('vertical preset and rhyme mode adjust the prompt', () => {
    expect(buildAiPrompt({ variant: 'single', presetId: 'vertical' })).toContain('vertical 9:16');
    expect(buildAiPrompt({ variant: 'single', mode: 'rhyme' })).toContain('KIDS RHYME');
  });
});
