import fs from 'node:fs';
import path from 'node:path';
import type {
  NovelEditChatResult,
  NoveliseEpisodeInput,
  ScreenplayDraft,
} from '../../shared/director';
import type { NovelChapter } from '../../shared/libraries';
import { diffLines, diffStats } from '../diff';
import type { NovelStore } from '../novels';
import { sanitizeFolderName } from '../studio/folders';
import type { StudioService } from '../studio/service';
import type { DirectorLlmDeps } from './bible';
import { noveliseEpisodeChunked } from './novelise';

export async function convertNovelToScreenplay(
  input: {
    projectId: string;
    chapterId: string;
    directorProvider?: string;
    directorModel?: string;
  },
  deps: DirectorLlmDeps & {
    novelStore: NovelStore;
    studioService: StudioService;
  },
): Promise<ScreenplayDraft> {
  const chapter = deps.novelStore.get(input.chapterId);
  if (!chapter) throw new Error(`Novel chapter not found: ${input.chapterId}`);
  const state = deps.studioService.state(input.projectId);

  let screenplayText = '';
  let provider = input.directorProvider || 'local-director';
  let model = input.directorModel || 'deterministic-screenplay-v1';

  if (deps.runLlm) {
    try {
      const prompt = [
        'Convert the following novel chapter into a clean episode screenplay with scene headings (INT./EXT.), action lines, and character dialogue.',
        `Title: ${chapter.title}`,
        `Prose:\n${chapter.text.slice(0, 6000)}`,
      ].join('\n\n');
      const res = await deps.runLlm(prompt);
      if (res.text.trim()) {
        screenplayText = res.text.trim();
        provider = res.provider;
        model = res.model;
      }
    } catch {
      // Deterministic fallback below
    }
  }

  if (!screenplayText) {
    const paragraphs = chapter.text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    screenplayText = paragraphs
      .map(
        (p, idx) =>
          `## Scene ${idx + 1}: ${chapter.title} (${idx === 0 ? 'Opening' : idx === paragraphs.length - 1 ? 'Climax' : 'Beat'})\n\n[ACTION]\n${p}\n\nNARRATOR (V.O.):\n${p.slice(0, 220)}`,
      )
      .join('\n\n');
  }

  const scriptDir = state?.folder
    ? path.join(state.folder.folderPath, 'Script')
    : path.join(process.cwd(), 'Script');
  fs.mkdirSync(scriptDir, { recursive: true });
  const fileName = `S${chapter.seasonNumber}E${chapter.chapterNumber}_${sanitizeFolderName(chapter.title)}_screenplay.txt`;
  const scriptFilePath = path.join(scriptDir, fileName);
  fs.writeFileSync(scriptFilePath, screenplayText, 'utf8');

  return {
    projectId: input.projectId,
    chapterId: chapter.id,
    seasonNumber: chapter.seasonNumber,
    episodeNumber: chapter.chapterNumber,
    title: chapter.title,
    screenplayText,
    scriptFilePath,
    approved: false,
    provider,
    model,
  };
}

export async function proposeScreenplayEdit(
  input: {
    projectId: string;
    instruction: string;
    currentText: string;
    directorProvider?: string;
    directorModel?: string;
  },
  deps: DirectorLlmDeps = {},
): Promise<NovelEditChatResult> {
  const instruction = input.instruction.trim();
  const before = input.currentText;
  let proposedText = before;
  let provider = input.directorProvider || 'local-director';
  let model = input.directorModel || 'deterministic-screenplay-v1';

  if (deps.runLlm) {
    try {
      const prompt = [
        'Apply the targeted edit instruction to this screenplay. Return ONLY the revised screenplay.',
        `Instruction: ${instruction}`,
        `Screenplay:\n${before}`,
      ].join('\n\n');
      const res = await deps.runLlm(prompt);
      if (res.text.trim()) {
        proposedText = res.text.trim();
        provider = res.provider;
        model = res.model;
      }
    } catch {
      // Deterministic fallback below
    }
  }

  if (proposedText === before && instruction) {
    proposedText = `${before.trimEnd()}\n\n[SCREENPLAY EDIT: ${instruction}]`;
  }

  const diff = diffLines(before, proposedText);
  return {
    chapterId: input.projectId,
    proposedText,
    rationale: `Screenplay edit: "${instruction}"`,
    diff,
    stats: diffStats(diff),
    provider,
    model,
  };
}

/**
 * "Recreate episode": loops back to the single Part 3 generator
 * (`noveliseEpisodeChunked`, no second generator), archives the old novel
 * and audio version, regenerates, and updates the screenplay.
 */
export async function recreateEpisodeFromPart3(
  input: NoveliseEpisodeInput,
  deps: DirectorLlmDeps & {
    studioService: StudioService;
    novelStore: NovelStore;
  },
): Promise<{ chapter: NovelChapter; screenplay: ScreenplayDraft }> {
  const nov = await noveliseEpisodeChunked(input, deps);
  const screenplay = await convertNovelToScreenplay(
    {
      projectId: input.projectId,
      chapterId: nov.chapter.id,
      directorProvider: input.directorProvider,
      directorModel: input.directorModel,
    },
    deps,
  );
  return { chapter: nov.chapter, screenplay };
}
