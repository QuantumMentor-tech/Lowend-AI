import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { StudioStore } from '../../src/core/studio/store';
import { StudioService } from '../../src/core/studio/service';
import { ConsistencyStore } from '../../src/core/consistency';
import { CameraPresetStore } from '../../src/core/camera';
import { NovelStore } from '../../src/core/novels';
import {
  approveAssetsAndSync,
  approveCastAndWorld,
  buildSceneBreakdown,
  canStartPart7,
  convertNovelToScreenplay,
  generateCastAndWorld,
  generateConsistencyAssets,
  generateStoryBibleDraft,
  noveliseEpisodeChunked,
  proposeNovelEdit,
  recreateEpisodeFromPart3,
  renderSceneKeyframes,
  runChunkedTts,
  splitTextIntoSentenceChunks,
} from '../../src/core/director';

function makeEnv() {
  const dir = mkdtempSync(path.join(tmpdir(), 'lowend-dir-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  const projectsRoot = path.join(dir, 'projects');
  const studioService = new StudioService({
    store: new StudioStore(db),
    projectsRoot,
    user: 'tester',
  });
  const consistencyStore = new ConsistencyStore(db);
  const novelStore = new NovelStore(db);
  return {
    dir,
    db,
    studioService,
    consistencyStore,
    novelStore,
    cleanup() {
      db.close();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        /* best effort */
      }
    },
  };
}

describe('Director 3-Part Pipeline', () => {
  it('Part 1: enforces transcript rights notice and produces schema-validated Story Bible', async () => {
    await expect(
      generateStoryBibleDraft({
        directorProvider: 'openai',
        directorModel: 'gpt-6.1-terra',
        title: 'Transcript Show',
        type: 'series',
        seasons: 1,
        parts: 1,
        episodesPerSeason: 8,
        sceneFrameMode: 2,
        genres: ['Drama'],
        visualStyle: 'Cinematic',
        culturalVersion: 'Global',
        storyInputKind: 'transcript',
        storyInputText: 'Speaker 1: Hello.',
        transcriptRightsConfirmed: false,
      }),
    ).rejects.toThrow(/Rights notice/);

    const bible = await generateStoryBibleDraft({
      directorProvider: 'openai',
      directorModel: 'gpt-6.1-terra',
      title: 'Jade Lantern',
      type: 'series',
      seasons: 2,
      parts: 1,
      episodesPerSeason: 10,
      sceneFrameMode: 3,
      genres: ['Mystery', 'Fantasy'],
      visualStyle: 'Donghua',
      culturalVersion: 'East Asian',
      storyInputKind: 'lore',
      storyInputText: 'A floating archive guards lost memories.',
      transcriptRightsConfirmed: false,
    });
    expect(bible.title).toBe('Jade Lantern');
    expect(bible.actOutline.length).toBeGreaterThanOrEqual(2);
    expect(bible.rawText).toContain('Story Bible');
  });

  it('Part 2: generates cast & world JSON, creates folder tree + .docx, and registers Consistency Library entities', async () => {
    const { studioService, consistencyStore, cleanup } = makeEnv();
    try {
      const setup = {
        directorProvider: 'openai',
        directorModel: 'gpt-6.1-terra',
        title: 'Jade Lantern',
        type: 'series' as const,
        seasons: 1,
        parts: 1,
        episodesPerSeason: 6,
        sceneFrameMode: 2 as const,
        genres: ['Mystery'],
        visualStyle: 'Donghua',
        culturalVersion: 'East Asian',
        storyInputKind: 'description' as const,
        storyInputText: 'Lantern keepers solve spirit mysteries.',
        transcriptRightsConfirmed: false,
      };
      const bible = await generateStoryBibleDraft(setup);
      const created = studioService.create({ title: bible.title, type: 'series' });
      studioService.continuitySaveBible(created.projectId, bible.rawText);

      const generated = await generateCastAndWorld({ setup, bible });
      expect(generated.characters.length).toBeGreaterThanOrEqual(1);
      expect(generated.places.length).toBeGreaterThanOrEqual(1);

      const approved = await approveCastAndWorld(created.projectId, generated, {
        studioService,
        consistencyStore,
      });

      expect(existsSync(approved.docxPath)).toBe(true);
      expect(existsSync(path.join(approved.folderPath, 'Novel'))).toBe(true);
      expect(existsSync(path.join(approved.folderPath, 'Audio'))).toBe(true);

      const registered = consistencyStore.list({ projectId: created.projectId });
      expect(registered.some((e) => e.type === 'character' && e.voiceId !== null)).toBe(true);
      expect(registered.some((e) => e.type === 'voice')).toBe(true);
      expect(registered.some((e) => e.type === 'place')).toBe(true);
      expect(registered.some((e) => e.type === 'building')).toBe(true);
      expect(registered.some((e) => e.type === 'object')).toBe(true);
      expect(registered.some((e) => e.type === 'tool')).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('Part 3: novelises in chunks, runs resumable sentence-split TTS, and proposes diff edits', async () => {
    const { studioService, novelStore, cleanup } = makeEnv();
    try {
      const created = studioService.create({ title: 'Jade Lantern', type: 'series' });
      studioService.continuitySaveBible(created.projectId, 'Bible text for continuity.');
      studioService.continuityApproveBible(created.projectId);

      const nov = await noveliseEpisodeChunked(
        {
          projectId: created.projectId,
          projectTitle: 'Jade Lantern',
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'The First Gate',
          chunks: 3,
        },
        { studioService, novelStore },
      );
      expect(nov.chunksGenerated).toBe(3);
      expect(existsSync(nov.novelFilePath)).toBe(true);
      expect(readFileSync(nov.novelFilePath, 'utf8')).toContain('The First Gate');

      // Sentence boundary chunking
      const sentences = splitTextIntoSentenceChunks(
        'First sentence ends here. Second sentence is also short. Third sentence completes the paragraph.',
        55,
      );
      expect(sentences.length).toBeGreaterThanOrEqual(2);
      expect(sentences.every((s) => s.endsWith('.'))).toBe(true);

      // Resumable chunked TTS
      let synthCalls = 0;
      const firstRun = await runChunkedTts(
        {
          chapterId: nov.chapter.id,
          voice: 'en-US-AriaNeural',
          maxCharsPerChunk: 80,
        },
        {
          novelStore,
          studioService,
          synthesizeChunk: async () => {
            synthCalls++;
            return { bytes: Uint8Array.from([1, 2, 3, 4]) };
          },
        },
      );
      expect(firstRun.status).toBe('done');
      expect(firstRun.completedChunks).toBe(firstRun.totalChunks);
      expect(existsSync(firstRun.outputPath!)).toBe(true);
      expect(synthCalls).toBe(firstRun.totalChunks);

      // Resume from partial progress skips completed chunks
      let resumedCalls = 0;
      const resumed = await runChunkedTts(
        {
          chapterId: nov.chapter.id,
          voice: 'en-US-AriaNeural',
          maxCharsPerChunk: 80,
          resumeFrom: {
            ...firstRun,
            completedChunks: Math.max(0, firstRun.totalChunks - 1),
            status: 'paused',
          },
        },
        {
          novelStore,
          studioService,
          synthesizeChunk: async () => {
            resumedCalls++;
            return { bytes: Uint8Array.from([5, 6]) };
          },
        },
      );
      expect(resumedCalls).toBe(Math.min(1, firstRun.totalChunks));
      expect(resumed.status).toBe('done');

      // In-app AI chat edit diff
      const edit = await proposeNovelEdit({
        chapterId: nov.chapter.id,
        instruction: 'Add a final suspense line',
        currentText: nov.chapter.text,
      });
      expect(edit.stats.added).toBeGreaterThan(0);
      expect(edit.diff.some((d) => d.type === 'add')).toBe(true);
    } finally {
      cleanup();
    }
  });

  it('Parts 4-6: generates & approves sheets/Voices, converts/recreates screenplay, breaks down scenes (2/3 frames) & gates Part 7', async () => {
    const { db, studioService, consistencyStore, novelStore, cleanup } = makeEnv();
    try {
      const cameraStore = new CameraPresetStore(db);
      const setup = {
        directorProvider: 'openai',
        directorModel: 'gpt-6.1-terra',
        title: 'Jade Lantern',
        type: 'series' as const,
        seasons: 1,
        parts: 1,
        episodesPerSeason: 6,
        sceneFrameMode: 3 as const,
        genres: ['Mystery'],
        visualStyle: 'Donghua',
        culturalVersion: 'East Asian',
        storyInputKind: 'description' as const,
        storyInputText: 'Lantern keepers solve spirit mysteries.',
        transcriptRightsConfirmed: false,
      };
      const bible = await generateStoryBibleDraft(setup);
      const created = studioService.create({ title: bible.title, type: 'series' });
      const generated = await generateCastAndWorld({ setup, bible });
      await approveCastAndWorld(created.projectId, generated, {
        studioService,
        consistencyStore,
      });

      // Part 4: Generate consistency sheets & Voices/ samples, then approve + sync
      const assets = await generateConsistencyAssets(
        { projectId: created.projectId, imageModel: 'flux2-klein', ttsVoice: 'en-US-AriaNeural' },
        { studioService, consistencyStore },
      );
      expect(assets.items.length).toBeGreaterThanOrEqual(5);
      const charItem = assets.items.find((i) => i.type === 'character');
      expect(charItem?.voiceAudioPath).toContain('Voices');
      expect(existsSync(charItem!.imagePath)).toBe(true);
      expect(existsSync(charItem!.voiceAudioPath!)).toBe(true);

      const approvedAssets = approveAssetsAndSync(created.projectId, assets, {
        consistencyStore,
      });
      expect(approvedAssets.state.approved).toBe(true);
      expect(approvedAssets.syncedCount).toBe(assets.items.length);

      // Part 3 -> Part 5: Novelise, convert to screenplay, then "Recreate episode" loops back to Part 3
      const nov = await noveliseEpisodeChunked(
        {
          projectId: created.projectId,
          projectTitle: 'Jade Lantern',
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'Episode 1',
        },
        { studioService, novelStore },
      );
      const screenplay = await convertNovelToScreenplay(
        { projectId: created.projectId, chapterId: nov.chapter.id },
        { novelStore, studioService },
      );
      expect(existsSync(screenplay.scriptFilePath)).toBe(true);

      const recreated = await recreateEpisodeFromPart3(
        {
          projectId: created.projectId,
          projectTitle: 'Jade Lantern',
          seasonNumber: 1,
          episodeNumber: 1,
          title: 'Episode 1',
        },
        { studioService, novelStore },
      );
      expect(recreated.chapter.version).toBe(2);
      expect(novelStore.versions(nov.chapter.id).length).toBe(2);

      // Part 6: Strict scene breakdown (3-frame mode) + keyframe rendering gated on Part 4
      const breakdown = await buildSceneBreakdown(
        {
          projectId: created.projectId,
          screenplayText: recreated.screenplay.screenplayText,
          sceneFrameMode: 3,
        },
        { cameraStore },
      );
      expect(breakdown.scenes.length).toBeGreaterThanOrEqual(1);
      expect(breakdown.scenes[0]!.keyframePrompts.map((k) => k.slot)).toEqual([
        'start',
        'middle',
        'end',
      ]);

      await expect(
        renderSceneKeyframes(
          { projectId: created.projectId, breakdown, part4Approved: false },
          { studioService, consistencyStore },
        ),
      ).rejects.toThrow(/Part 4/);

      const rendered = await renderSceneKeyframes(
        { projectId: created.projectId, breakdown, part4Approved: true },
        { studioService, consistencyStore },
      );
      expect(rendered.renderedCount).toBe(breakdown.scenes.length * 3);
      expect(existsSync(rendered.breakdown.scenes[0]!.keyframePrompts[0]!.imagePath!)).toBe(true);

      expect(canStartPart7(true, false)).toBe(false);
      expect(canStartPart7(true, true)).toBe(true);
    } finally {
      cleanup();
    }
  });
});
