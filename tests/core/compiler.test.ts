import { describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { ConsistencyStore } from '../../src/core/consistency';
import { loadCapabilities } from '../../src/core/providers/capabilities';
import {
  UnknownTagError,
  compileScenePrompt,
  submitCompiledVideoJob,
} from '../../src/core/compiler';
import type { SceneBreakdown, SceneBreakdownItem } from '../../src/shared/director';
import type { TagSyntaxMode, AudioStrategy, FrameExecutionMode } from '../../src/shared/compiler';

function setupCompilerFixtures() {
  const dir = mkdtempSync(path.join(tmpdir(), 'lowend-comp-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  const store = new ConsistencyStore(db);

  // Create 5 entities in Consistency Library (plus 1 unused entity for selective injection test)
  store.save({
    type: 'character',
    scope: 'project',
    projectId: 'p1',
    name: 'Lin Mei',
    tag: '@lin_mei',
    prompt: 'Heroine in indigo coat',
    sheetPath: '/sheets/lin_mei.png',
    voicePrompt: 'Warm alto',
    voiceAudioPath: '/voices/lin_mei.wav',
  });
  store.save({
    type: 'place',
    scope: 'project',
    projectId: 'p1',
    name: 'Lantern Courtyard',
    tag: '@lantern_courtyard',
    prompt: 'Wet cobbles with paper lanterns',
    images: ['/sheets/courtyard.png'],
  });
  store.save({
    type: 'object',
    scope: 'project',
    projectId: 'p1',
    name: 'Brass Seal',
    tag: '@brass_seal',
    prompt: 'Engraved heirloom token',
    images: ['/sheets/seal.png'],
  });
  store.save({
    type: 'tool',
    scope: 'project',
    projectId: 'p1',
    name: 'Surveyor Compass',
    tag: '@compass',
    prompt: 'Ornate brass compass',
    images: ['/sheets/compass.png'],
  });
  store.save({
    type: 'building',
    scope: 'project',
    projectId: 'p1',
    name: 'Archive Pavilion',
    tag: '@pavilion',
    prompt: 'Multi-tiered timber pavilion',
    images: ['/sheets/pavilion.png'],
  });
  // Unused entity — must NEVER be injected into scenes that don't mention it
  store.save({
    type: 'object',
    scope: 'project',
    projectId: 'p1',
    name: 'Unused Relic',
    tag: '@unused_relic',
    prompt: 'Should not appear',
    images: ['/sheets/unused.png'],
  });

  const entities = store.list({ projectId: 'p1' });
  const registry = loadCapabilities(
    path.resolve('resources', 'video_model_capabilities.json'),
  );

  const sceneWith5Refs: SceneBreakdownItem = {
    sceneIndex: 1,
    title: 'Courtyard Encounter',
    dialogue: [
      { character: '@lin_mei', line: 'Hold up the @brass_seal.', emotionalTone: 'urgent' },
    ],
    cameraPresetId: 'cam-1',
    cameraAngle: 'Anamorphic Hero Push',
    cameraMovement: 'push-in (measured)',
    characterBehavior: 'raises @compass beneath the eaves of @pavilion.',
    place: '@lantern_courtyard',
    lightingAndShadows: 'Warm lantern key light',
    weather: 'Light mist',
    backgroundActivity: 'Swirling sparks',
    keyframePrompts: [
      { slot: 'start', prompt: 'Start frame', imagePath: '/kf/s1_start.png' },
      { slot: 'middle', prompt: 'Mid frame', imagePath: '/kf/s1_mid.png' },
      { slot: 'end', prompt: 'End frame', imagePath: '/kf/s1_end.png' },
    ],
  };

  return {
    dir,
    entities,
    registry,
    sceneWith5Refs,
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

describe('Prompt Compiler & Model Capability Adapter', () => {
  const MATRIX: {
    modelId: string;
    frameMode: 2 | 3;
    expectedSyntax: TagSyntaxMode;
    expectedFrameMode: FrameExecutionMode;
    expectedAudio: AudioStrategy;
    expectedMaxAttached: number;
    expectedMinDropped: number;
  }[] = [
    {
      modelId: 'gemini-omni-1.2-flash',
      frameMode: 2,
      expectedSyntax: 'bracket_image',
      expectedFrameMode: 'start_end_frames',
      expectedAudio: 'native_without_reference',
      expectedMaxAttached: 4,
      expectedMinDropped: 1, // Two keyframes occupy two of the six image slots.
    },
    {
      modelId: 'gemini-omni-1.2-flash',
      frameMode: 3,
      expectedSyntax: 'bracket_image',
      expectedFrameMode: 'split_subclips_and_stitch',
      expectedAudio: 'native_without_reference',
      expectedMaxAttached: 4,
      expectedMinDropped: 1,
    },
    {
      modelId: 'comfy:video_wan22_5b_ti2v',
      frameMode: 2,
      expectedSyntax: 'inline_name',
      expectedFrameMode: 'two_pass_first_frame_then_video',
      expectedAudio: 'silent_plus_tts_overlay',
      expectedMaxAttached: 2,
      expectedMinDropped: 3, // 5 refs, maxTotalRefs = 2 -> 3 dropped
    },
    {
      modelId: 'comfy:video_wan22_5b_ti2v',
      frameMode: 3,
      expectedSyntax: 'inline_name',
      expectedFrameMode: 'split_subclips_and_stitch',
      expectedAudio: 'silent_plus_tts_overlay',
      expectedMaxAttached: 2,
      expectedMinDropped: 3,
    },
    {
      modelId: 'comfy:video_wan22_14b_i2v',
      frameMode: 2,
      expectedSyntax: 'at_image',
      expectedFrameMode: 'two_pass_first_frame_then_video',
      expectedAudio: 'silent_plus_tts_overlay',
      expectedMaxAttached: 3,
      expectedMinDropped: 2,
    },
    {
      modelId: 'comfy:video_wan22_14b_i2v',
      frameMode: 3,
      expectedSyntax: 'at_image',
      expectedFrameMode: 'split_subclips_and_stitch',
      expectedAudio: 'silent_plus_tts_overlay',
      expectedMaxAttached: 3,
      expectedMinDropped: 2,
    },
    {
      modelId: 'fal-ai/kling-v2-master',
      frameMode: 2,
      expectedSyntax: 'at_element',
      expectedFrameMode: 'two_pass_first_frame_then_video',
      expectedAudio: 'native_without_reference',
      expectedMaxAttached: 4,
      expectedMinDropped: 1,
    },
    {
      modelId: 'fal-ai/kling-v2-master',
      frameMode: 3,
      expectedSyntax: 'at_element',
      expectedFrameMode: 'multi_keyframe',
      expectedAudio: 'native_without_reference',
      expectedMaxAttached: 4,
      expectedMinDropped: 1,
    },
    {
      modelId: 'fal-ai/luma-ray-2',
      frameMode: 2,
      expectedSyntax: 'bracket_image',
      expectedFrameMode: 'start_end_frames',
      expectedAudio: 'native_with_reference',
      expectedMaxAttached: 3,
      expectedMinDropped: 2,
    },
    {
      modelId: 'fal-ai/luma-ray-2',
      frameMode: 3,
      expectedSyntax: 'bracket_image',
      expectedFrameMode: 'split_subclips_and_stitch',
      expectedAudio: 'native_with_reference',
      expectedMaxAttached: 3,
      expectedMinDropped: 2,
    },
  ];

  it.each(MATRIX)(
    'compiles $modelId (frameMode=$frameMode) with expected syntax, frame strategy, audio, and priority trim',
    ({
      modelId,
      frameMode,
      expectedSyntax,
      expectedFrameMode,
      expectedAudio,
      expectedMaxAttached,
      expectedMinDropped,
    }) => {
      const { entities, registry, sceneWith5Refs, cleanup } = setupCompilerFixtures();
      try {
        const scene: SceneBreakdownItem = {
          ...sceneWith5Refs,
          keyframePrompts:
            frameMode === 2
              ? sceneWith5Refs.keyframePrompts.filter((k) => k.slot !== 'middle')
              : sceneWith5Refs.keyframePrompts,
        };

        const preflight = compileScenePrompt({
          projectId: 'p1',
          scene,
          sceneFrameMode: frameMode,
          entities,
          registry,
          modelId,
        });

        expect(preflight.tagSyntax).toBe(expectedSyntax);
        expect(preflight.frameMode).toBe(expectedFrameMode);
        expect(preflight.audioStrategy).toBe(expectedAudio);
        expect(preflight.attachedAssets.length).toBe(expectedMaxAttached);
        expect(preflight.droppedAssets.length).toBeGreaterThanOrEqual(expectedMinDropped);

        // Selective injection: @unused_relic must NEVER be attached or dropped
        expect(
          [...preflight.attachedAssets, ...preflight.droppedAssets].some(
            (a) => a.originalTag === '@unused_relic',
          ),
        ).toBe(false);

        // Priority: speaking character + main place are always kept first
        expect(preflight.attachedAssets[0]!.originalTag).toBe('@lin_mei');
        expect(preflight.attachedAssets[1]!.originalTag).toBe('@lantern_courtyard');

        // Dual binding on models supporting voice references
        if (expectedAudio === 'native_with_reference') {
          expect(preflight.attachedAssets[0]!.voiceAudioPath).toBe('/voices/lin_mei.wav');
        } else {
          expect(preflight.attachedAssets[0]!.voiceAudioPath).toBeNull();
        }
      } finally {
        cleanup();
      }
    },
  );

  it('Tag Linter rejects unknown @tags before compiling', () => {
    const { entities, registry, sceneWith5Refs, cleanup } = setupCompilerFixtures();
    try {
      const badScene: SceneBreakdownItem = {
        ...sceneWith5Refs,
        characterBehavior: 'picks up @nonexistent_sword',
      };
      expect(() =>
        compileScenePrompt({
          projectId: 'p1',
          scene: badScene,
          sceneFrameMode: 2,
          entities,
          registry,
          modelId: 'gemini-omni-1.2-flash',
        }),
      ).toThrow(UnknownTagError);
    } finally {
      cleanup();
    }
  });

  it('submits through runner with last-frame chaining, sub-clip stitching, failover retry, and reproducibility manifest', async () => {
    const { dir, entities, registry, sceneWith5Refs, cleanup } = setupCompilerFixtures();
    try {
      const breakdown: SceneBreakdown = {
        projectId: 'p1',
        sceneFrameMode: 3,
        scenes: [
          sceneWith5Refs,
          { ...sceneWith5Refs, sceneIndex: 2, title: 'Second Beat' },
        ],
        approved: true,
        provider: 'local',
        model: 'v1',
      };

      const seenModels: string[] = [];
      const seenChainFrames: (string | null)[] = [];

      const result = await submitCompiledVideoJob(
        {
          projectId: 'p1',
          breakdown,
          modelId: 'comfy:video_wan22_5b_ti2v',
          failoverModels: ['comfy:video_wan22_14b_i2v'],
        },
        {
          entities,
          registry,
          outDir: path.join(dir, 'out'),
          stitchClips: async ([firstClip], output) => copyFileSync(firstClip, output),
          executeClip: async (req) => {
            seenModels.push(req.modelId);
            seenChainFrames.push(req.previousLastFramePath);
            // Simulate first provider failing on first call to verify failover retry!
            if (seenModels.length === 1) {
              throw new Error('Primary ComfyUI node busy');
            }
            return {
              clipBytes: Uint8Array.from([10, 20, 30]),
              lastFrameBytes: Uint8Array.from([99, 98, 97]),
            };
          },
        },
      );

      expect(seenModels[0]).toBe('comfy:video_wan22_5b_ti2v');
      expect(seenModels[1]).toBe('comfy:video_wan22_14b_i2v');
      expect(seenChainFrames.some((f) => f !== null)).toBe(true);
      expect(existsSync(result.finalStitchedPath)).toBe(true);
      expect(result.sceneResults.length).toBe(2);
      expect(result.sceneResults[0]!.compiledRequest).toBeTruthy();

      const manifestPath = path.join(dir, 'out', `${result.jobId}_manifest.json`);
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      expect(manifest.sceneResults[0].compiledRequest.model).toBe('comfy:video_wan22_5b_ti2v');
    } finally {
      cleanup();
    }
  });
});
