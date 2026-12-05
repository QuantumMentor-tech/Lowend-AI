import { parseScript } from '../script';
import type { LongFilmSettings, MicroDramaSettings } from '../../shared/longform';

export interface SequencePlan {
  title: string;
  sceneCount: number;
  firstScene: number;
  lastScene: number;
}

export interface ActPlan {
  title: string;
  sequences: SequencePlan[];
}

export interface ScreenplayStructure {
  acts: ActPlan[];
  sceneCount: number;
}

const ACT_HEADING = /^(?:ACT|Act)\s+(?:[IVXLC]+|\d+)\b/;
const SEQUENCE_HEADING = /^(?:SEQUENCE|Sequence)\s+(?:\d+|[IVXLC]+)\b/;
const SCENE_HEADING = /^(?:INT|EXT|INT\.?\/EXT|I\/E)[.\s]/i;
const CHARACTER_CUE = /^([A-Z][A-Z0-9 ._'-]{1,30})(?:\s*\([^)]*\))?\s*:?$/;

/** Acts > Sequences > Scenes from screenplay-style headings. */
export function analyzeScreenplay(script: string): ScreenplayStructure {
  const lines = script.split(/\r?\n/);
  const acts: ActPlan[] = [];
  const parsed = parseScript(script);
  let currentAct: ActPlan | null = null;
  let currentSequence: SequencePlan | null = null;
  let scene = -1;

  const ensureAct = (): ActPlan => {
    if (!currentAct) {
      currentAct = { title: 'Act 1', sequences: [] };
      acts.push(currentAct);
    }
    return currentAct;
  };
  const ensureSequence = (): SequencePlan => {
    const act = ensureAct();
    if (!currentSequence) {
      currentSequence = {
        title: `Sequence ${act.sequences.length + 1}`,
        sceneCount: 0,
        firstScene: scene + 1,
        lastScene: scene,
      };
      act.sequences.push(currentSequence);
    }
    return currentSequence;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (ACT_HEADING.test(line)) {
      currentAct = { title: line.toUpperCase(), sequences: [] };
      acts.push(currentAct);
      currentSequence = null;
      continue;
    }
    if (SEQUENCE_HEADING.test(line)) {
      ensureAct();
      currentSequence = {
        title: line.toUpperCase(),
        sceneCount: 0,
        firstScene: scene + 1,
        lastScene: scene,
      };
      currentAct?.sequences.push(currentSequence);
      continue;
    }
    if (SCENE_HEADING.test(line)) {
      scene += 1;
      const sequence = ensureSequence();
      sequence.sceneCount += 1;
      sequence.lastScene = scene;
    }
  }

  const sceneCount = Math.max(parsed.scenes.length, scene + 1);
  if (acts.length === 0) {
    return {
      sceneCount,
      acts: [{ title: 'ACT 1', sequences: [{ title: 'SEQUENCE 1', sceneCount, firstScene: 0, lastScene: Math.max(0, sceneCount - 1) }] }],
    };
  }
  for (const act of acts) {
    if (act.sequences.length === 0) {
      act.sequences.push({
        title: 'SEQUENCE 1',
        sceneCount: Math.max(0, sceneCount),
        firstScene: 0,
        lastScene: Math.max(0, sceneCount - 1),
      });
    }
  }
  return { acts, sceneCount };
}

export function suggestBeatSheet(film: LongFilmSettings): string[] {
  const acts = film.structure === 'five-act' ? 5 : 3;
  const runtime = Math.max(5, film.runtimeMinutes);
  const beats: string[] = [];
  for (let i = 1; i <= acts; i += 1) {
    beats.push(`ACT ${i} (${Math.round(runtime / acts)} min): opening image, rising complication, turn, and exit into the next act.`);
  }
  return beats;
}

export function suggestMicroDramaArc(settings: MicroDramaSettings): string[] {
  const count = Math.max(10, Math.min(60, Math.round(settings.episodeCount)));
  return Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    if (n === 1) return `Episode 1: hook in the first 3 seconds — ${settings.hook || 'a secret is exposed'}.`;
    if (n === count) return `Episode ${n}: final cliffhanger / season turn — ${settings.cliffhanger || 'a door opens on a new threat'}.`;
    if (n % 5 === 0) return `Episode ${n}: mid-arc reversal; a relationship changes and the stakes rise.`;
    return `Episode ${n}: escalation; new complication, dialogue-heavy confrontation, end on a question.`;
  });
}

export function microDramaIssues(settings: MicroDramaSettings): string[] {
  const issues: string[] = [];
  if (!settings.hook.trim()) issues.push('Write a hook for the first 3 seconds.');
  if (!settings.cliffhanger.trim()) issues.push('Write the episode-ending cliffhanger.');
  if (!settings.title.trim()) issues.push('Give the first episode a title.');
  if (!settings.thumbnail.trim()) issues.push('Choose or describe an episode thumbnail.');
  if (!settings.seasonArc.trim()) issues.push('Write the season arc.');
  if (settings.episodeSeconds < 60 || settings.episodeSeconds > 120) issues.push('Episodes must be 60–120 seconds.');
  if (settings.episodeCount < 10 || settings.episodeCount > 60) issues.push('Season arc must plan 10–60 episodes.');
  return issues;
}

const COPYRIGHT_TERMS = [
  'disney',
  'pixar',
  'marvel',
  'dc comics',
  'star wars',
  'harry potter',
  'batman',
  'spider-man',
  'spiderman',
  'mickey mouse',
  'elsa',
  'pokémon',
  'pokemon',
  'nintendo',
  'studio ghibli',
  'ghibli',
  'simpsons',
  'barbie',
];

const REAL_PERSON_HINTS = ['real person', 'celebrity', 'looks exactly like', 'portrayed by', 'a photo of'];

/** Conservative warnings for prompts that name real people or copyrighted characters. */
export function contentWarnings(text: string): string[] {
  const lower = text.toLowerCase();
  const warnings: string[] = [];
  const found = COPYRIGHT_TERMS.filter((term) => lower.includes(term));
  if (found.length) {
    warnings.push(`Possible copyrighted characters or franchises: ${found.join(', ')}. Use an original design instead.`);
  }
  if (REAL_PERSON_HINTS.some((hint) => lower.includes(hint))) {
    warnings.push('The prompt may refer to a real person. Do not name or imitate a real person without permission.');
  }
  return warnings;
}

export function characterCues(script: string): string[] {
  const names = new Set<string>();
  for (const line of script.split(/\r?\n/)) {
    const trimmed = line.trim();
    const beforeColon = trimmed.includes(':') ? trimmed.slice(0, trimmed.indexOf(':')).trim() : trimmed;
    const match = CHARACTER_CUE.exec(beforeColon);
    if (!match) continue;
    const name = match[1].trim();
    if (name.length < 2) continue;
    if (/^(INT|EXT|I\/E|CUT TO|FADE|ACT|SEQUENCE|THE END)\b/i.test(name)) continue;
    names.add(name);
  }
  return [...names];
}

export function estimateSequenceCost(sceneCount: number, perSceneUsd = 0.08): { low: number; high: number } {
  const low = Math.round(sceneCount * perSceneUsd * 100) / 100;
  return { low, high: Math.round(low * 3 * 100) / 100 };
}
