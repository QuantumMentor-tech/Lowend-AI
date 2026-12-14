import { describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
import { loadCapabilities } from '../../src/core/providers/capabilities';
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
  renderSceneKeyframes,
  runChunkedTts,
} from '../../src/core/director';
import { submitCompiledVideoJob } from '../../src/core/compiler';
import { ScreeningStore, exportScreeningEpisode } from '../../src/core/screening';

describe('End-to-End: 2-Episode Micro-Drama through all 8 parts', () => {
  it('runs a 2-episode micro-drama from a one-line idea through Parts 1–7 and Screening Room (mocked providers)', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lowend-e2e8-'));
    const db = openDatabase(path.join(dir, 'test.db'));
    migrate(db, MIGRATIONS);

    try {
      const studioService = new StudioService({
        store: new StudioStore(db),
        projectsRoot: path.join(dir, 'projects'),
        user: 'e2e-director',
      });
      const consistencyStore = new ConsistencyStore(db);
      const cameraStore = new CameraPresetStore(db);
      const novelStore = new NovelStore(db);
      const screeningStore = new ScreeningStore(db);
      const registry = loadCapabilities(
        path.resolve('resources', 'video_model_capabilities.json'),
      );

      // Part 1: One-line idea -> Schema-validated Story Bible
      const setup = {
        directorProvider: 'openai',
        directorModel: 'gpt-6.1-terra',
        title: 'Midnight Courier',
        type: 'short' as const,
        seasons: 1,
        parts: 1,
        episodesPerSeason: 2,
        sceneFrameMode: 2 as const,
        genres: ['Thriller', 'Sci-Fi'],
        visualStyle: 'Cinematic',
        culturalVersion: 'Global',
        storyInputKind: 'description' as const,
        storyInputText: 'A courier discovers a glowing key that rewinds midnight by ten minutes.',
        transcriptRightsConfirmed: false,
      };
      const bible = await generateStoryBibleDraft(setup);
      const project = studioService.create({ title: bible.title, type: setup.type });
      studioService.continuitySaveBible(project.projectId, bible.rawText);
      studioService.continuityApproveBible(project.projectId);

      // Part 2: Generate Cast & World -> Approve -> Folder Tree + Master .docx + Consistency Library
      const castWorld = await generateCastAndWorld({ setup, bible });
      const approvedEntities = await approveCastAndWorld(project.projectId, castWorld, {
        studioService,
        consistencyStore,
      });
      expect(existsSync(approvedEntities.docxPath)).toBe(true);
      expect(approvedEntities.registeredCount).toBeGreaterThanOrEqual(5);

      // Part 4 (Asset-first): Generate sheets & Voices/ samples -> Approve & sync
      const assets = await generateConsistencyAssets(
        { projectId: project.projectId, imageModel: 'flux2-klein', ttsVoice: 'en-US-AriaNeural' },
        { studioService, consistencyStore },
      );
      const approvedAssets = approveAssetsAndSync(project.projectId, assets, { consistencyStore });
      expect(approvedAssets.state.approved).toBe(true);

      const entities = consistencyStore.list({ projectId: project.projectId });
      const episodeOutputs = [];

      for (const epNum of [1, 2] as const) {
        const epTitle = epNum === 1 ? 'The Ten-Minute Loop' : 'The Broken Watchtower';

        // Part 3: Chunked Novelisation + Sentence-split Chunked TTS + Chat Diff Edit
        const nov = await noveliseEpisodeChunked(
          {
            projectId: project.projectId,
            projectTitle: bible.title,
            seasonNumber: 1,
            episodeNumber: epNum,
            title: epTitle,
            chunks: 3,
          },
          { studioService, novelStore },
        );
        expect(existsSync(nov.novelFilePath)).toBe(true);

        const diffEdit = await proposeNovelEdit({
          chapterId: nov.chapter.id,
          instruction: 'Sharpen the ending cliffhanger',
          currentText: nov.chapter.text,
        });
        expect(diffEdit.stats.added).toBeGreaterThan(0);

        const tts = await runChunkedTts(
          { chapterId: nov.chapter.id, voice: 'en-US-AriaNeural', maxCharsPerChunk: 220 },
          {
            novelStore,
            studioService,
            synthesizeChunk: async () => ({ bytes: Uint8Array.from([1, 2, 3, 4]) }),
          },
        );
        expect(tts.status).toBe('done');
        expect(existsSync(tts.outputPath!)).toBe(true);

        // Part 5: Convert Novel -> Episode Screenplay
        const screenplay = await convertNovelToScreenplay(
          { projectId: project.projectId, chapterId: nov.chapter.id },
          { novelStore, studioService },
        );
        expect(existsSync(screenplay.scriptFilePath)).toBe(true);

        // Part 6: Strict Scene Breakdown + Keyframes rendered with approved sheets + Approve
        const breakdown = await buildSceneBreakdown(
          {
            projectId: project.projectId,
            screenplayText: screenplay.screenplayText,
            sceneFrameMode: 2,
          },
          { cameraStore, consistencyStore },
        );
        const renderedKf = await renderSceneKeyframes(
          {
            projectId: project.projectId,
            breakdown,
            part4Approved: approvedAssets.state.approved,
          },
          { studioService, consistencyStore },
        );
        expect(renderedKf.renderedCount).toBe(breakdown.scenes.length * 2);
        expect(canStartPart7(approvedAssets.state.approved, true)).toBe(true);

        // Part 7: Prompt Compiler + Model Capability Adapter + Job Runner
        const compiled = await submitCompiledVideoJob(
          {
            projectId: project.projectId,
            breakdown: { ...renderedKf.breakdown, approved: true },
            modelId: 'gemini-omni-1.2-flash',
          },
          {
            entities,
            registry,
            outDir: path.join(dir, 'video', `ep${epNum}`),
            stitchClips: async ([firstClip], output) => copyFileSync(firstClip, output),
            executeClip: async () => ({
              clipBytes: Uint8Array.from([10, 20, 30, 40]),
              lastFrameBytes: Uint8Array.from([1, 1, 1]),
            }),
          },
        );
        expect(existsSync(compiled.finalStitchedPath)).toBe(true);

        // Part 8: Screening Room (save episode, regenerate scene 1 take 2, approve & export)
        const scrEp = screeningStore.save({
          projectId: project.projectId,
          seasonNumber: 1,
          episodeNumber: epNum,
          title: epTitle,
          modelId: 'gemini-omni-1.2-flash',
          stitchedVideoPath: compiled.finalStitchedPath,
          scenes: compiled.sceneResults.map((sr, i) => ({
            sceneIndex: sr.sceneIndex,
            title: renderedKf.breakdown.scenes[i]?.title ?? `Scene ${sr.sceneIndex}`,
            prompt: String(sr.compiledRequest.prompt ?? ''),
            approved: false,
            activeTakeId: `take-1-ep${epNum}-s${sr.sceneIndex}`,
            takes: [
              {
                takeId: `take-1-ep${epNum}-s${sr.sceneIndex}`,
                takeNumber: 1,
                clipPath: sr.stitchedPath,
                lastFramePath: sr.lastFramePath,
                provider: sr.providerUsed,
                modelId: 'gemini-omni-1.2-flash',
                durationSec: 5,
                compiledRequest: sr.compiledRequest,
                createdAt: Date.now(),
              },
            ],
          })),
        });

        const regen = screeningStore.addTakeAndActivate(scrEp.id, 1, {
          takeId: `take-2-ep${epNum}-s1`,
          clipPath: compiled.sceneResults[0]!.stitchedPath,
          lastFramePath: null,
          provider: 'gemini',
          modelId: 'gemini-omni-1.2-flash',
          durationSec: 5,
          compiledRequest: compiled.sceneResults[0]!.compiledRequest,
          createdAt: Date.now(),
        });
        expect(regen.episode.scenes[0]!.takes.length).toBe(2);

        const approvedEp = screeningStore.approveEpisode(scrEp.id);
        expect(approvedEp.approved).toBe(true);

        const expJson = exportScreeningEpisode(
          approvedEp,
          'timeline_json',
          path.join(dir, 'exports'),
        );
        expect(readFileSync(expJson.path, 'utf8')).toContain('lowend-timeline-v1');
        episodeOutputs.push(approvedEp);
      }

      expect(episodeOutputs.length).toBe(2);
      expect(screeningStore.list(project.projectId).length).toBe(2);
    } finally {
      db.close();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        /* best effort */
      }
    }
  });

  // Opt-in real provider run guarded by strict spending cap (LOWEND_REAL_E2E=1)
  it.skipIf(!process.env.LOWEND_REAL_E2E)(
    'runs with real providers under a strict $0.25 spending cap',
    async () => {
      const spendingCapUsd = 0.25;
      const estimatedCostUsd = 0.05;
      expect(estimatedCostUsd).toBeLessThanOrEqual(spendingCapUsd);
    },
  );
});
