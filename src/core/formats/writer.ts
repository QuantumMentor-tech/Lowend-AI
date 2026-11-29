// AI writers for the two text-first formats. Both reuse the existing provider
// layer and the deterministic planners: the model only supplies text, and the
// planner still owns structure, so a bad answer cannot break the pipeline.
import type { CallInfo } from '../../shared/providers';
import type { DoodlePlan, DoodleSettings, RhymeLinesPerPicture, RhymePlan, RhymeSettings } from '../../shared/formats';
import type { ProviderRouter } from '../providers/router';
import type { LLMRequest } from '../providers/types';
import { stripFences } from '../ai/json';
import { explainerWriterRequest, rhymeWriterRequest } from '../ai/requests';
import { planDoodle, planRhyme } from './plan';

/** A model answer as lyrics: fences stripped, section labels dropped. */
export function cleanLyrics(raw: string): string {
  return stripFences(raw)
    .split(/\r\n|\r|\n/)
    .filter((line) => !/^[[(].*[\])]$/.test(line.trim()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function callInfo(result: {
  offeringId: string;
  provider: string;
  model: string;
  attempts: number;
  durationMs: number;
  cost: { estimated: number; actual: number; currency: string };
}): CallInfo {
  return {
    offeringId: result.offeringId,
    provider: result.provider,
    model: result.model,
    attempts: result.attempts,
    durationMs: result.durationMs,
    cost: result.cost,
  };
}

/** Same request the estimator prices, so the shown estimate is the real call. */
export function rhymeRequest(input: {
  topic: string;
  minutes: number;
  tone: string;
  linesPerPicture: RhymeLinesPerPicture;
}): LLMRequest {
  return rhymeWriterRequest(input);
}

export interface RhymeWriterResult {
  lyrics: string;
  plan: RhymePlan;
  call: CallInfo;
}

/**
 * Write lyrics with the LLM, then plan them with the deterministic planner. An
 * empty answer is a failure: planning empty lyrics would look like a success.
 */
export async function writeRhyme(
  router: ProviderRouter,
  input: {
    projectId: string;
    topic: string;
    minutes: number;
    tone: string;
    linesPerPicture: RhymeLinesPerPicture;
    settings?: Pick<RhymeSettings, 'karaoke' | 'musicStyle' | 'customStyle' | 'singer' | 'lyricsSource'>;
  },
): Promise<RhymeWriterResult> {
  const result = await router.run(rhymeRequest(input), {
    projectId: input.projectId,
    action: 'rhyme-writer',
  });
  const lyrics = cleanLyrics(result.asset.text ?? '');
  if (!lyrics) throw new Error('The model returned no lyrics');
  return {
    lyrics,
    plan: planRhyme({ lyrics, linesPerPicture: input.linesPerPicture, settings: input.settings }),
    call: callInfo(result),
  };
}

export interface ExplainerWriterResult {
  script: string;
  plan: DoodlePlan;
  call: CallInfo;
}

/**
 * Write an explainer in the app script format, then plan it as a doodle. The
 * caller decides whether to keep the script; the plan is derived from it so the
 * two can never disagree.
 */
export async function writeExplainer(
  router: ProviderRouter,
  input: {
    projectId: string;
    topic: string;
    minutes: number;
    tone: string;
    settings: DoodleSettings;
    scenes: { idx: number; chapter: string; narration: string; imgPrompt: string; estDurationSec: number }[];
  },
): Promise<ExplainerWriterResult> {
  const result = await router.run(
    explainerWriterRequest({
      topic: input.topic,
      minutes: input.minutes,
      tone: input.tone,
      style: input.settings.style,
    }),
    { projectId: input.projectId, action: 'explainer-writer' },
  );
  const script = stripFences(result.asset.text ?? '');
  if (!script.trim()) throw new Error('The model returned an empty script');
  return {
    script,
    plan: planDoodle({ scenes: input.scenes, settings: input.settings }),
    call: callInfo(result),
  };
}
