import { describe, expect, it } from 'vitest';
import { buildRepairMessages, buildScriptWriterMessages, buildHookMessages } from '../../src/core/ai/prompts';
import { hookDoctorRequest, improveScriptRequest, scriptWriterRequest } from '../../src/core/ai/requests';
import { requestForAction } from '../../src/core/costs/estimator';
import type { LLMRequest } from '../../src/core/providers/types';

function textOf(request: LLMRequest): string {
  return request.messages.map((m) => m.content).join('\n');
}

describe('script writer prompt', () => {
  it('enforces the DSL in the system prompt', () => {
    const messages = buildScriptWriterMessages({
      topic: 'a lighthouse',
      minutes: 5,
      tone: 'calm',
      facts: 'fiction',
    });
    const system = messages.find((m) => m.role === 'system')?.content ?? '';
    expect(system).toContain('[TITLE:');
    expect(system).toContain('[CAST: Name =');
    expect(system).toContain('[IMG:');
    expect(system).toContain('# Chapter');
    expect(system).toContain('@Name:');
    expect(system).toMatch(/Output the script only/i);
    expect(system).toMatch(/must be declared in a \[CAST/i);
  });

  it('passes topic, length budget, tone and fact mode', () => {
    const messages = buildScriptWriterMessages({
      topic: 'the sea',
      minutes: 2,
      tone: 'suspenseful',
      facts: 'facts',
    });
    const user = messages.find((m) => m.role === 'user')?.content ?? '';
    expect(user).toContain('Topic: the sea');
    expect(user).toContain('about 2 minute(s)');
    expect(user).toContain('roughly 300 spoken words');
    expect(user).toContain('suspenseful');
    expect(user).toMatch(/verifiable, widely known facts/i);
  });

  it('switches the style hint for rhyme/sleep presets', () => {
    const rhyme = buildScriptWriterMessages({
      topic: 'x',
      minutes: 1,
      tone: 'playful',
      facts: 'fiction',
      mode: 'rhyme',
    });
    expect(rhyme[1].content).toMatch(/rhyming couplets/i);

    const sleep = buildScriptWriterMessages({
      topic: 'x',
      minutes: 10,
      tone: 'calm',
      facts: 'fiction',
      presetId: 'sleep',
    });
    expect(sleep[1].content).toMatch(/No sudden events/i);
  });

  it('lists doctor problems in the repair prompt', () => {
    const messages = buildRepairMessages('[TITLE: T]', [
      { line: 3, code: 'unknown-name', message: 'unknown', detail: 'Ghost' },
    ]);
    expect(textOf({ kind: 'llm', messages })).toContain('line 3: [unknown-name] unknown (Ghost)');
  });

  it('asks the hook doctor for strict JSON', () => {
    const messages = buildHookMessages('Scene text');
    expect(messages[0].content).toContain('"score"');
    expect(messages[0].content).toContain('"hooks"');
    expect(messages[1].content).toContain('Scene text');
  });
});

describe('request builders', () => {
  it('uses clarified requirements in both generation and estimation', () => {
    const input = {
      projectId: 'clock-garden',
      topic: 'A clock needs fixing.',
      minutes: 3,
      tone: 'suspenseful',
      facts: 'fiction' as const,
      storyConstraint: 'Dev must hear exactly three brass chimes on the Platform.',
    };
    const request = scriptWriterRequest(input);
    expect(textOf(request)).toContain('Story requirements to preserve: ' + input.storyConstraint);
    expect(textOf(request)).toContain('about 3 minute(s)');
    expect(textOf(request)).toContain('Tone: suspenseful.');
    expect(requestForAction('script-writer', input)).toEqual(request);
  });
  it('scales the output budget with the requested minutes', () => {
    const short = scriptWriterRequest({ projectId: 'p', topic: 't', minutes: 1, tone: 'calm', facts: 'fiction' });
    const long = scriptWriterRequest({ projectId: 'p', topic: 't', minutes: 20, tone: 'calm', facts: 'fiction' });
    expect(short.maxOutputTokens).toBeLessThan(long.maxOutputTokens ?? 0);
    expect(short.maxOutputTokens).toBeGreaterThanOrEqual(700);
    expect(long.maxOutputTokens).toBeLessThanOrEqual(16000);
  });

  it('marks the hook request as JSON and keeps it small', () => {
    const request = hookDoctorRequest('script');
    expect(request.json).toBe(true);
    expect(request.maxOutputTokens).toBe(900);
  });

  it('sizes the improve budget from the script length', () => {
    const small = improveScriptRequest('one two three');
    const big = improveScriptRequest('word '.repeat(2000));
    expect(small.maxOutputTokens).toBeGreaterThan(0);
    expect(big.maxOutputTokens).toBeGreaterThan(small.maxOutputTokens ?? 0);
  });

  it('maps every action to a provider request', () => {
    expect(requestForAction('script-writer', { topic: 'x', minutes: 3 }).kind).toBe('llm');
    expect(requestForAction('hook-doctor', { script: 'x' }).kind).toBe('llm');
    expect(requestForAction('improve-script', { script: 'x', instructions: 'shorter' }).kind).toBe('llm');
    const improve = requestForAction('improve-script', { script: 'x', instructions: 'shorter' }) as LLMRequest;
    expect(textOf(improve)).toContain('shorter');
  });
});
