import fs from 'node:fs';
import path from 'node:path';
import type {
  ChunkedTtsProgress,
  NovelEditChatInput,
  NovelEditChatResult,
  NoveliseEpisodeInput,
} from '../../shared/director';
import type { NovelChapter } from '../../shared/libraries';
import { diffLines, diffStats } from '../diff';
import type { NovelStore } from '../novels';
import { sanitizeFolderName } from '../studio/folders';
import type { StudioService } from '../studio/service';
import type { DirectorLlmDeps } from './bible';
import { STORY_SOURCE_HEADING } from './bible';
import { parseScript } from '../script';
import { concatWav } from '../audio';
import { inspectAudio, readMedia } from './media';

/**
 * Split long prose into sentence-boundary chunks of at most `maxChars`
 * (falling back to word boundaries only if a single sentence exceeds `maxChars`).
 */
export function splitTextIntoSentenceChunks(text: string, maxChars = 450): string[] {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [cleaned];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    if (!current) {
      if (sentence.length <= maxChars) {
        current = sentence;
      } else {
        // Hard-split oversized single sentence at word boundary
        for (const word of sentence.split(/\s+/)) {
          if (!current) current = word;
          else if (current.length + 1 + word.length <= maxChars) current += ' ' + word;
          else {
            chunks.push(current);
            current = word;
          }
        }
      }
    } else if (current.length + 1 + sentence.length <= maxChars) {
      current += ' ' + sentence;
    } else {
      chunks.push(current);
      current = sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function noveliseEpisodeChunked(
  input: NoveliseEpisodeInput,
  deps: DirectorLlmDeps & {
    studioService: StudioService;
    novelStore: NovelStore;
  },
): Promise<{ chapter: NovelChapter; novelFilePath: string; chunksGenerated: number; draftMode: 'provider' | 'source' | 'template' }> {
  const chunkCount = Math.max(1, Math.min(6, input.chunks ?? 3));
  const continuity = deps.studioService.continuityContext(
    input.projectId,
    4000,
    input.title,
  );
  const state = deps.studioService.state(input.projectId);
  const bible = state?.bible?.text ?? '';
  const sourceIndex = bible.indexOf(STORY_SOURCE_HEADING);
  const source = sourceIndex < 0 ? '' : bible.slice(sourceIndex + STORY_SOURCE_HEADING.length).trim();

  const existingList = deps.novelStore.list({
    projectId: input.projectId,
    seasonNumber: input.seasonNumber,
  });
  const existing = existingList.find((c) => c.chapterNumber === input.episodeNumber) ?? null;

  const beats = ['Opening & Atmosphere', 'Rising Conflict & Confrontation', 'Climax & Episode Hook'];
  const parts: string[] = [];
  let usedFallback = false;

  for (let i = 0; i < chunkCount; i++) {
    const beat = beats[i] ?? `Section ${i + 1}`;
    const prevTail = parts.length > 0 ? parts[parts.length - 1]!.slice(-300) : '';
    if (deps.runLlm) {
      try {
        const prompt = [
          `Write chunk ${i + 1}/${chunkCount} (${beat}) of Season ${input.seasonNumber}, Episode ${input.episodeNumber}: "${input.title}".`,
          `Continuity context:\n${continuity.text}`,
          source ? `Source story:\n${source}` : '',
          prevTail ? `Continue seamlessly from:\n...${prevTail}` : '',
          'Write vivid, cohesive novel prose (no markdown headers).',
        ]
          .filter(Boolean)
          .join('\n\n');
        const res = await deps.runLlm(prompt);
        if (res.text.trim()) {
          parts.push(res.text.trim());
          continue;
        }
      } catch {
        // Fall back to deterministic prose chunk
      }
    }

    usedFallback = true;
    if (source) {
      const scenes = parseScript(source).scenes;
      const adapted = scenes.map((scene) => [scene.imgPrompt, scene.narration,
        ...scene.dialogue.map(({ speaker, text }) => `${speaker}: ${text}`)].filter(Boolean).join('\n'));
      parts.splice(0, parts.length, ...adapted.filter(Boolean));
      if (!parts.length) parts.push(source);
      break;
    }
    parts.push(`[Template — ${beat}] Add the source events for "${input.title}" here.`);
  }

  const fullText = parts.join('\n\n');
  const chapter = deps.novelStore.save({
    id: existing?.id,
    projectId: input.projectId,
    projectTitle: input.projectTitle || state?.title || input.projectId,
    seasonNumber: input.seasonNumber,
    chapterNumber: input.episodeNumber,
    title: input.title,
    text: fullText,
    regenerate: Boolean(existing),
    note: usedFallback ? (source ? 'Offline draft from source scenes' : 'Novel template — source needed')
      : existing ? 'Re-novelised (chunked)' : 'Novelised (chunked)',
  });

  // Save to <projectFolder>/Novel/S{s}E{e}_{title}.txt
  const novelDir = state?.folder
    ? path.join(state.folder.folderPath, 'Novel')
    : path.join(process.cwd(), 'Novel');
  fs.mkdirSync(novelDir, { recursive: true });
  const fileName = `S${input.seasonNumber}E${input.episodeNumber}_${sanitizeFolderName(input.title)}.txt`;
  const novelFilePath = path.join(novelDir, fileName);
  fs.writeFileSync(novelFilePath, `${chapter.title}\n\n${chapter.text}\n`, 'utf8');

  return { chapter, novelFilePath, chunksGenerated: parts.length,
    draftMode: usedFallback ? source ? 'source' : 'template' : 'provider' };
}

export async function runChunkedTts(
  input: {
    chapterId: string;
    voice?: string;
    resumeFrom?: ChunkedTtsProgress | null;
    maxCharsPerChunk?: number;
  },
  deps: {
    novelStore: NovelStore;
    studioService: StudioService;
    synthesizeChunk: (text: string, voice: string, outPath: string) => Promise<{ bytes: Uint8Array }>;
    joinAudio?: (inputs: string[], output: string) => Promise<void>;
    onProgress?: (progress: ChunkedTtsProgress) => void;
  },
): Promise<ChunkedTtsProgress> {
  const chapter = deps.novelStore.get(input.chapterId);
  if (!chapter) throw new Error(`Novel chapter not found: ${input.chapterId}`);

  const voice = input.voice || chapter.audioVoice || 'en-US-AriaNeural';
  const chunks = splitTextIntoSentenceChunks(chapter.text, input.maxCharsPerChunk ?? 450);
  const state = deps.studioService.state(chapter.projectId);
  const audioDir = state?.folder
    ? path.join(state.folder.folderPath, 'Audio')
    : path.join(process.cwd(), 'Audio');
  fs.mkdirSync(audioDir, { recursive: true });

  const chunkPaths: string[] = [...(input.resumeFrom?.chunkPaths ?? [])];
  let completed = 0;
  const resumeLimit = Math.min(input.resumeFrom?.completedChunks ?? 0, chunks.length);
  while (completed < resumeLimit && inspectAudio(readMedia(chunkPaths[completed]))) completed++;
  chunkPaths.length = completed;

  for (let i = completed; i < chunks.length; i++) {
    const chunkBase = path.join(
      audioDir,
      `${chapter.id}_chunk_${String(i + 1).padStart(3, '0')}`,
    );
    const { bytes } = await deps.synthesizeChunk(chunks[i]!, voice, chunkBase + '.wav');
    const media = inspectAudio(bytes);
    if (!media) throw new Error('Narration provider returned empty or invalid audio.');
    const chunkPath = chunkBase + '.' + media.extension;
    fs.writeFileSync(chunkPath, bytes);
    chunkPaths[i] = chunkPath;
    completed = i + 1;
    deps.onProgress?.({
      chapterId: chapter.id,
      totalChunks: chunks.length,
      completedChunks: completed,
      status: 'running',
      chunkPaths: [...chunkPaths],
      outputPath: null,
    });
  }

  const buffers = chunkPaths.map((file) => fs.readFileSync(file));
  if (!buffers.length || buffers.some((bytes) => !inspectAudio(bytes))) throw new Error('No usable narration was produced.');
  const joined = buffers.length === 1 ? buffers[0] : concatWav(buffers);
  const extension = joined ? inspectAudio(joined)?.extension : 'wav';
  if (!extension) throw new Error('Could not validate the final narration.');
  const outputPath = path.join(audioDir,
    `S${chapter.seasonNumber}E${chapter.chapterNumber}_${sanitizeFolderName(chapter.title)}.${extension}`);
  if (joined) fs.writeFileSync(outputPath, joined);
  else if (deps.joinAudio) await deps.joinAudio(chunkPaths, outputPath);
  else throw new Error('Set up FFmpeg to join these narration files.');
  if (!inspectAudio(readMedia(outputPath))) throw new Error('Could not validate the final narration.');

  // Archive previous version in NovelStore with the new narrated audio path
  deps.novelStore.save({
    id: chapter.id,
    projectId: chapter.projectId,
    projectTitle: chapter.projectTitle,
    seasonNumber: chapter.seasonNumber,
    chapterNumber: chapter.chapterNumber,
    title: chapter.title,
    text: chapter.text,
    audioPath: outputPath,
    audioVoice: voice,
    regenerate: true,
    note: `Chunked TTS (${chunks.length} chunks, ${voice})`,
  });

  const done: ChunkedTtsProgress = {
    chapterId: chapter.id,
    totalChunks: chunks.length,
    completedChunks: chunks.length,
    status: 'done',
    chunkPaths,
    outputPath,
  };
  deps.onProgress?.(done);
  return done;
}

export async function proposeNovelEdit(
  input: NovelEditChatInput,
  deps: DirectorLlmDeps = {},
): Promise<NovelEditChatResult> {
  const instruction = input.instruction.trim();
  const before = input.currentText;
  let proposedText = before;
  const rationale = `Applied requested edit: "${instruction}".`;
  let provider = input.directorProvider || 'local-director';
  let model = input.directorModel || 'deterministic-editor-v1';

  if (deps.runLlm) {
    try {
      const prompt = [
        'Apply the targeted edit instruction to the chapter prose. Return ONLY the revised chapter prose.',
        `Instruction: ${instruction}`,
        `Current prose:\n${before}`,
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
    proposedText = `${before.trimEnd()}\n\n[Revised per "${instruction}"]`;
  }

  const diff = diffLines(before, proposedText);
  const stats = diffStats(diff);

  return {
    chapterId: input.chapterId,
    proposedText,
    rationale,
    diff,
    stats,
    provider,
    model,
  };
}
