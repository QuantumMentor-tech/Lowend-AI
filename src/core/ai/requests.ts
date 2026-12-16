// Turns feature inputs into provider requests. Both the cost estimator and the
// services use these builders, so an estimate always matches what is sent.
import type { ScriptWriterInput } from '../../shared/providers';
import type { LLMRequest } from '../providers/types';
import {
  buildExplainerWriterMessages,
  buildHookMessages,
  buildImproveMessages,
  buildRepairMessages,
  buildRhymeWriterMessages,
  buildScriptWriterMessages,
  type ScriptProblem,
  type ScriptWriterPromptInput,
} from './prompts';

export function outputBudgetForWords(words: number): number {
  return Math.max(700, Math.min(16000, Math.round(words * 1.7) + 400));
}

export function scriptWriterRequest(input: ScriptWriterInput): LLMRequest {
  const minutes = Math.max(0.5, Math.min(60, Number(input.minutes) || 5));
  return {
    kind: 'llm',
    messages: buildScriptWriterMessages({
      topic: input.topic,
      minutes,
      tone: input.tone,
      facts: input.facts,
      storyConstraint: input.storyConstraint,
      presetId: (input.presetId as ScriptWriterPromptInput['presetId']) ?? undefined,
      mode: (input.mode as ScriptWriterPromptInput['mode']) ?? undefined,
    }),
    temperature: 0.8,
    maxOutputTokens: outputBudgetForWords(minutes * 150),
  };
}

export function hookDoctorRequest(script: string): LLMRequest {
  return { kind: 'llm', messages: buildHookMessages(script), temperature: 0.4, maxOutputTokens: 900, json: true };
}

export function improveScriptRequest(script: string, instructions = ''): LLMRequest {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  return {
    kind: 'llm',
    messages: buildImproveMessages(script, instructions),
    temperature: 0.6,
    maxOutputTokens: outputBudgetForWords(words),
  };
}

export function repairRequest(script: string, problems: ScriptProblem[]): LLMRequest {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  return {
    kind: 'llm',
    messages: buildRepairMessages(script, problems),
    temperature: 0.2,
    maxOutputTokens: outputBudgetForWords(words),
  };
}

export interface RhymeWriterInput {
  topic: string;
  minutes: number;
  tone: string;
  linesPerPicture?: number;
}

/** Lyrics are short and song-like, so the budget follows lines, not prose. */
export function rhymeWriterRequest(input: RhymeWriterInput): LLMRequest {
  const minutes = Math.max(0.5, Math.min(10, Number(input.minutes) || 1));
  return {
    kind: 'llm',
    messages: buildRhymeWriterMessages({
      topic: input.topic,
      minutes,
      tone: input.tone,
      linesPerPicture: input.linesPerPicture ?? 2,
    }),
    temperature: 0.8,
    maxOutputTokens: Math.max(600, Math.min(3000, Math.round(minutes * 60 * 12))),
  };
}

export interface ExplainerWriterInput {
  topic: string;
  minutes: number;
  tone: string;
  style?: string;
}

export function explainerWriterRequest(input: ExplainerWriterInput): LLMRequest {
  const minutes = Math.max(0.5, Math.min(20, Number(input.minutes) || 3));
  return {
    kind: 'llm',
    messages: buildExplainerWriterMessages({
      topic: input.topic,
      minutes,
      tone: input.tone,
      style: input.style ?? 'doodle',
    }),
    temperature: 0.7,
    maxOutputTokens: outputBudgetForWords(minutes * 150),
  };
}
