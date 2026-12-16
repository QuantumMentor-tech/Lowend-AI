import { z } from 'zod';
import type { ProjectSetupInput, StoryBibleDraft } from '../../shared/director';
import { extractJsonObject } from '../ai/json';
import { parseScript } from '../script';

export const STORY_SOURCE_HEADING = '\n\n# Source material\n';

export const StoryBibleDraftSchema = z.object({
  title: z.string().trim().min(1).max(160),
  logline: z.string().trim().min(4).max(400),
  premise: z.string().trim().min(10).max(2000),
  themes: z.array(z.string().trim().min(1)).min(1).max(10),
  setting: z.string().trim().min(4).max(1000),
  tone: z.string().trim().min(2).max(200),
  visualDirection: z.string().trim().min(4).max(1000),
  culturalNotes: z.string().trim().min(2).max(1000),
  actOutline: z.array(z.string().trim().min(2)).min(2).max(12),
});

export interface DirectorLlmDeps {
  /** Text-only LLM runner. Director LLM only writes and plans; never generates media. */
  runLlm?: (prompt: string) => Promise<{ text: string; provider: string; model: string }>;
}

export function formatStoryBibleText(draft: Omit<StoryBibleDraft, 'rawText' | 'provider' | 'model'>): string {
  return [
    `# ${draft.title} — Story Bible`,
    '',
    `**Logline:** ${draft.logline}`,
    '',
    `## Premise`,
    draft.premise,
    '',
    `## Themes`,
    ...draft.themes.map((t) => `- ${t}`),
    '',
    `## Setting & Cultural Notes`,
    draft.setting,
    draft.culturalNotes,
    '',
    `## Tone & Visual Direction`,
    `Tone: ${draft.tone}`,
    draft.visualDirection,
    '',
    `## Act / Episode Outline`,
    ...draft.actOutline.map((a, i) => `${i + 1}. ${a}`),
  ].join('\n');
}

export async function generateStoryBibleDraft(
  input: ProjectSetupInput,
  deps: DirectorLlmDeps = {},
): Promise<StoryBibleDraft> {
  if (input.storyInputKind === 'transcript' && !input.transcriptRightsConfirmed) {
    throw new Error(
      'Rights notice confirmation is required before using a pasted or uploaded transcript.',
    );
  }

  const title = input.title.trim() || 'Untitled Project';
  const source = input.storyInputText.trim();
  const script = parseScript(source);
  const genres = input.genres.length > 0 ? input.genres.join(', ') : 'Drama';

  if (deps.runLlm) {
    const prompt = [
      'You are the Director LLM. You ONLY write and plan; never output image/audio/video generation commands.',
      'Return ONLY a single JSON object with keys: title, logline, premise, themes (array), setting, tone, visualDirection, culturalNotes, actOutline (array).',
      `Title: ${title}`,
      `Format: ${input.type} | Seasons: ${input.seasons} | Parts: ${input.parts} | Episodes/Season: ${input.episodesPerSeason} | Scene Frame Mode: ${input.sceneFrameMode}-frame`,
      `Genres: ${genres} | Visual Style: ${input.visualStyle} | Cultural Version: ${input.culturalVersion}`,
      `Source (${input.storyInputKind}):\n${input.storyInputText.slice(0, 6000)}`,
    ].join('\n\n');

    try {
      const res = await deps.runLlm(prompt);
      const extracted = extractJsonObject(res.text);
      const parsed = StoryBibleDraftSchema.parse(extracted ?? JSON.parse(res.text));
      return {
        ...parsed,
        rawText: formatStoryBibleText(parsed) + (source ? STORY_SOURCE_HEADING + source : ''),
        provider: res.provider,
        model: res.model,
      };
    } catch {
      // Fall through to deterministic schema-validated draft
    }
  }

  const snippet = input.storyInputText.trim() || `A ${genres.toLowerCase()} story set in ${input.culturalVersion}.`;
  const base = StoryBibleDraftSchema.parse({
    title,
    logline: `${title}: ${snippet.slice(0, 140)}`,
    premise: `${snippet.slice(0, 600)} Structured for ${input.type} (${input.seasons} season(s), ${input.episodesPerSeason} episode(s)/season, ${input.sceneFrameMode}-frame scenes).`,
    themes: input.genres.length > 0 ? input.genres : ['Identity', 'Conflict', 'Transformation'],
    setting: script.places.map((place) => `${place.name} · ${place.description}`).join('\n') || 'Setting to be confirmed.',
    tone: `${genres} · ${input.visualStyle}`,
    visualDirection: `${input.visualStyle} framing using ${input.sceneFrameMode}-frame scene beats.`,
    culturalNotes: `Grounded in ${input.culturalVersion} cultural conventions, architecture, and etiquette.`,
    actOutline: script.scenes.filter((scene) => scene.imgPrompt).map((scene) =>
      [scene.imgPrompt, scene.narration].filter(Boolean).join(' ')).concat(script.scenes.some((scene) => scene.imgPrompt) ? [] : [
      'Act I — Inciting incident and world establishment',
      'Act II — Escalating stakes and character trials',
      'Act III — Climax, resolution, and season/episode hook',
    ]),
  });

  return {
    ...base,
    rawText: formatStoryBibleText(base) + (source ? STORY_SOURCE_HEADING + source : ''),
    provider: 'local-director',
    model: script.scenes.some((scene) => scene.imgPrompt) ? 'source-outline' : 'outline-template',
  };
}
