import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { StoryBibleDraftSchema, generateStoryBibleDraft } from '../../src/core/director/bible';
import { GeneratedCastAndWorldSchema, generateCastAndWorld } from '../../src/core/director/entities';
import { CameraPresetProposalSchema, proposeCameraPreset } from '../../src/core/camera/ai';
import { SceneBreakdownSchema, buildSceneBreakdown } from '../../src/core/director/breakdown';
import { TimelineContractSchema, exportTimelineJson } from '../../src/core/editor/contract';
import { CameraPresetStore } from '../../src/core/camera/store';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { loadArchitectureAllowlist, scanModelFolder } from '../../src/core/models/scanner';
import { openAiChatAdapter } from '../../src/core/providers/llm/openai-chat';
import { anthropicAdapter } from '../../src/core/providers/llm/anthropic';
import { geminiAdapter } from '../../src/core/providers/llm/gemini';
import { openAiImagesAdapter } from '../../src/core/providers/image/openai';
import { geminiImageAdapter } from '../../src/core/providers/image/gemini';
import { falVideoAdapter } from '../../src/core/providers/video/fal';
import { ProviderError } from '../../src/core/providers/errors';
import type { ProviderCallContext } from '../../src/core/providers/types';

function makeCtx(
  provider: string,
  model: string,
  fetchImpl: ProviderCallContext['fetch'],
): ProviderCallContext {
  return {
    offering: {
      id: `${provider}/${model}`,
      kind: 'llm',
      provider,
      model,
      label: model,
      enabled: true,
      pricing: { unit: 'request', perUnit: 0.01 },
      capabilities: { kind: 'llm' },
    },
    provider: {
      label: provider,
      api: provider,
      auth: 'bearer',
      enabled: true,
      baseUrl: 'https://api.example.test',
      timeoutMs: 5000,
    },
    apiKey: 'test-secret-key',
    signal: new AbortController().signal,
    fetch: fetchImpl,
    now: () => 1000,
    requestId: 'req-test',
    meta: { projectId: 'p1', action: 'test' },
  };
}

describe('Reliability: Golden LLM Schemas & Repair Loops', () => {
  it('validates golden fixtures against every LLM/pipeline schema', () => {
    expect(() =>
      StoryBibleDraftSchema.parse({
        title: 'Golden Story',
        logline: 'A short logline.',
        premise: 'A complete golden premise for testing.',
        themes: ['Hope'],
        setting: 'Lantern city',
        tone: 'Dramatic',
        visualDirection: 'Cinematic 2-frame',
        culturalNotes: 'East Asian',
        actOutline: ['Act I', 'Act II'],
      }),
    ).not.toThrow();

    expect(() =>
      GeneratedCastAndWorldSchema.parse({
        characters: [
          {
            name: 'Lin Mei',
            tag: '@lin_mei',
            role: 'Lead',
            bio: 'Heroine',
            relationships: ['Friend of @kai'],
            face: 'Dark eyes',
            body: 'Agile',
            attire: 'Coat',
            voicePrompt: 'Warm alto',
            voiceStyle: 'Measured',
            suggestedVoice: 'en-US-AriaNeural',
          },
        ],
        places: [],
        buildings: [],
        objects: [],
        tools: [],
      }),
    ).not.toThrow();

    expect(() =>
      CameraPresetProposalSchema.parse({
        name: 'Golden Push',
        style: 'Cinematic',
        shotSize: 'medium',
        lensAngle: '35mm · eye-level',
        movementPath: 'push-in',
        pacing: 'measured',
        description: 'Smooth push-in',
        promptSnippet: 'cinematic medium push-in',
      }),
    ).not.toThrow();

    expect(() =>
      SceneBreakdownSchema.parse({
        scenes: [
          {
            sceneIndex: 1,
            title: 'Scene 1',
            dialogue: [{ character: 'Lin', line: 'Go.', emotionalTone: 'urgent' }],
            cameraPresetId: 'cam-1',
            cameraAngle: 'Medium',
            cameraMovement: 'push-in',
            characterBehavior: 'Steps forward',
            place: '@courtyard',
            lightingAndShadows: 'Warm',
            weather: 'Clear',
            backgroundActivity: 'Mist',
            keyframePrompts: [
              { slot: 'start', prompt: 'Start frame prompt' },
              { slot: 'end', prompt: 'End frame prompt' },
            ],
          },
        ],
      }),
    ).not.toThrow();

    const tlJson = exportTimelineJson({
      projectId: 'p1',
      aspect: '16:9',
      durationSec: 5,
      clips: [],
      captions: [],
    });
    expect(() => TimelineContractSchema.parse(JSON.parse(tlJson))).not.toThrow();
  });

  it('repairs/recovers cleanly when LLM returns malformed JSON or invalid schema', async () => {
    const malformedLlm = async () => ({
      text: '{bad json: [unclosed',
      provider: 'openai',
      model: 'gpt-test',
      costUsd: 0,
    });

    const setup = {
      directorProvider: 'openai',
      directorModel: 'gpt-test',
      title: 'Repair Test',
      type: 'short' as const,
      seasons: 1,
      parts: 1,
      episodesPerSeason: 2,
      sceneFrameMode: 2 as const,
      genres: ['Mystery'],
      visualStyle: 'Anime',
      culturalVersion: 'Global',
      storyInputKind: 'description' as const,
      storyInputText: 'A clockmaker discovers a missing hour.',
      transcriptRightsConfirmed: false,
    };

    const bible = await generateStoryBibleDraft(setup, { runLlm: malformedLlm });
    expect(StoryBibleDraftSchema.safeParse(bible).success).toBe(true);

    const cast = await generateCastAndWorld({ setup, bible }, { runLlm: malformedLlm });
    expect(GeneratedCastAndWorldSchema.safeParse(cast).success).toBe(true);

    const cam = await proposeCameraPreset({ style: 'Anime', intent: 'duel' }, { generate: malformedLlm });
    expect(CameraPresetProposalSchema.safeParse(cam.preset).success).toBe(true);

    const dir = mkdtempSync(path.join(tmpdir(), 'lowend-rel-'));
    try {
      const db = openDatabase(path.join(dir, 'test.db'));
      migrate(db, MIGRATIONS);
      const cameraStore = new CameraPresetStore(db);
      const bd = await buildSceneBreakdown(
        { projectId: 'p1', screenplayText: 'INT. SHOP - NIGHT\nClock ticks.', sceneFrameMode: 2 },
        { cameraStore, runLlm: malformedLlm },
      );
      expect(SceneBreakdownSchema.safeParse(bd).success).toBe(true);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Reliability: Provider Adapter Contracts & Failure Injection (offline, 401, 429, corrupt file)', () => {
  const ADAPTERS = [
    { name: 'openai-chat', adapter: openAiChatAdapter, req: { kind: 'llm' as const, messages: [{ role: 'user' as const, content: 'hi' }] } },
    { name: 'anthropic', adapter: anthropicAdapter, req: { kind: 'llm' as const, messages: [{ role: 'user' as const, content: 'hi' }] } },
    { name: 'gemini-llm', adapter: geminiAdapter, req: { kind: 'llm' as const, messages: [{ role: 'user' as const, content: 'hi' }] } },
    { name: 'openai-image', adapter: openAiImagesAdapter, req: { kind: 'image' as const, prompt: 'cat' } },
    { name: 'gemini-image', adapter: geminiImageAdapter, req: { kind: 'image' as const, prompt: 'cat' } },
    { name: 'fal-video', adapter: falVideoAdapter, req: { kind: 'video' as const, prompt: 'cat', seconds: 4 } },
  ];

  it.each(ADAPTERS)('$name fails cleanly on 401 auth, 429 rate_limit, and offline network errors', async ({ adapter, req }) => {
    // 401 auth
    await expect(
      adapter.run(
        req,
        makeCtx(adapter.api, 'm1', async () => ({
          ok: false,
          status: 401,
          text: async () => '{"error":{"message":"Invalid API key"}}',
        })),
      ),
    ).rejects.toMatchObject({ code: 'auth', retryable: false });

    // 429 rate_limit
    await expect(
      adapter.run(
        req,
        makeCtx(adapter.api, 'm1', async () => ({
          ok: false,
          status: 429,
          text: async () => '{"error":{"message":"Rate limit exceeded"}}',
        })),
      ),
    ).rejects.toMatchObject({ code: 'rate_limit', retryable: true });

    // Offline network failure
    await expect(
      adapter.run(
        req,
        makeCtx(adapter.api, 'm1', async () => {
          throw new ProviderError({ code: 'network', message: 'Offline', provider: adapter.api });
        }),
      ),
    ).rejects.toMatchObject({ code: 'network', retryable: true });
  });

  it('detects corrupt model files cleanly without crashing', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lowend-corrupt-'));
    try {
      writeFileSync(path.join(dir, 'corrupt.safetensors'), Buffer.from('not-a-valid-safetensors-file'));
      const allowlist = loadArchitectureAllowlist(path.resolve('resources', 'model_architecture_allowlist.json'));
      const scan = await scanModelFolder(dir, { allowlist });
      expect(scan.corruptCount).toBe(1);
      expect(scan.entries[0]!.runnable).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
