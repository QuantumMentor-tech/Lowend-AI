import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { JobEngine } from '../../src/core/jobs/engine';
import { JobStore } from '../../src/core/jobs/store';
import { NarrationService } from '../../src/core/narration/service';
import { SceneAudioStore } from '../../src/core/narration/store';
import { createCaptionsJob, createNarrationJob } from '../../src/core/narration/jobs';
import { planScene } from '../../src/core/narration/plan';
import { suggestVoicesFor, suggestVoices } from '../../src/core/narration/voices';
import { pcmToWav } from '../../src/core/audio/wav';
import { ProviderError } from '../../src/core/providers/errors';
import type { ProviderRouter } from '../../src/core/providers/router';
import type { NarrationSettings, VoiceInfo } from '../../src/shared/providers';

function wav(seconds: number): Uint8Array {
  return pcmToWav(new Uint8Array(Math.round(seconds * 24000) * 2), 24000, 1, 16);
}

const BASE_SETTINGS: NarrationSettings = {
  mode: 'one',
  storyteller: { provider: 'edge', voice: 'narrator', speed: 1 },
  fallback: { provider: 'edge', voice: 'fallback', speed: 1 },
  characters: {},
  templateId: null,
};

const SCENE = {
  idx: 0,
  chapter: 'One',
  narration: 'The lantern glowed in the fog.',
  dialogue: [{ speaker: 'Mara', text: 'Who is there?' }],
};

function makeDb() {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return db;
}

describe('scene planning', () => {
  it('uses the storyteller for everything in one-voice mode', () => {
    const plan = planScene(SCENE, BASE_SETTINGS);
    expect(plan.map((p) => p.role)).toEqual(['narration', 'Mara']);
    expect(plan.every((p) => p.voice.voice === 'narrator')).toBe(true);
  });

  it('gives each character its own voice in per-character mode', () => {
    const plan = planScene(SCENE, {
      ...BASE_SETTINGS,
      mode: 'per-character',
      characters: { Mara: { provider: 'edge', voice: 'mara-voice' } },
    });
    expect(plan[1].voice.voice).toBe('mara-voice');
    expect(plan[0].voice.voice).toBe('narrator');
  });

  it('skips empty lines', () => {
    expect(planScene({ ...SCENE, narration: '  ', dialogue: [{ speaker: 'Mara', text: '' }] }, BASE_SETTINGS)).toEqual(
      [],
    );
  });
});

describe('voice suggestions', () => {
  const voices: VoiceInfo[] = [
    { id: 'male-deep', label: 'Deep male', gender: 'male', tags: ['deep', 'mature'] },
    { id: 'female-warm', label: 'Warm female', gender: 'female', tags: ['warm', 'calm'] },
    { id: 'child', label: 'Child', gender: 'female', tags: ['young', 'child'] },
  ];

  it('puts a matching gender first', () => {
    const result = suggestVoices({ name: 'Mara', description: 'a woman in her sixties' }, voices);
    expect(result[0].voice).toBe('female-warm');
    expect(result).toHaveLength(3);
  });

  it('prefers a child voice for a child', () => {
    const result = suggestVoices({ name: 'Finn', description: 'a curious nine year old boy' }, voices);
    expect(result[0].voice).toBe('child');
  });

  it('ranks across providers', () => {
    const result = suggestVoicesFor({ name: 'Mara', description: 'an old woman' }, [
      { provider: 'edge', voices },
      { provider: 'openai', voices: [{ id: 'onyx', label: 'Onyx', gender: 'male' }] },
    ]);
    expect(result[0].provider).toBe('edge');
    expect(result.length).toBeLessThanOrEqual(3);
  });
});

describe('NarrationService', () => {
  function setup(routerRun: (text: string, voice: string) => Promise<Uint8Array>) {
    const db = makeDb();
    const store = new SceneAudioStore(db);
    const files = new Map<string, Uint8Array>();
    const router = {
      run: vi.fn(async (request: { text: string; voice?: string }) => {
        const bytes = await routerRun(request.text, request.voice ?? '');
        return { audio: { bytes, mime: 'audio/wav' }, provider: 'edge', usage: {}, asset: {} };
      }),
    } as unknown as ProviderRouter;

    const service = new NarrationService({
      router,
      store,
      outDir: (projectId) => '/out/' + projectId,
      writeFile: async (file, data) => {
        files.set(file, data);
      },
      mkdirp: async () => undefined,
      now: () => 42,
    });
    return { service, store, router, files, db };
  }

  it('writes one file per segment, measures durations and stores the scene', async () => {
    const { service, store, files } = setup(async (text) => wav(text.startsWith('The') ? 1.5 : 0.5));
    const info = await service.renderScene({ projectId: 'p1', scene: SCENE, settings: BASE_SETTINGS });

    expect(info.segments).toHaveLength(2);
    expect(info.durationSec).toBeCloseTo(2, 1);
    expect(files.size).toBe(3); // two segments + concatenated scene
    expect(info.scenePath?.endsWith('scene-01.wav')).toBe(true);
    expect(info.segments[1]).toMatchObject({ role: 'Mara', voice: 'narrator' });

    const stored = store.get('p1', 0);
    expect(stored?.durationSec).toBeCloseTo(2, 1);
    expect(stored?.segments).toHaveLength(2);
  });

  it('falls back to the fallback voice when the chosen one fails', async () => {
    const db = makeDb();
    const store = new SceneAudioStore(db);
    const router = {
      run: vi.fn(async (request: { voice?: string }) => {
        if (request.voice !== 'fallback') {
          throw new ProviderError({ code: 'auth', provider: 'edge', message: 'voice gone' });
        }
        return { audio: { bytes: wav(1), mime: 'audio/wav' }, provider: 'edge', usage: {}, asset: {} };
      }),
    } as unknown as ProviderRouter;

    const service = new NarrationService({
      router,
      store,
      outDir: () => '/out',
      writeFile: async () => undefined,
      mkdirp: async () => undefined,
    });

    const info = await service.renderScene({ projectId: 'p1', scene: SCENE, settings: BASE_SETTINGS });
    expect(info.segments.every((segment) => segment.fallbackUsed)).toBe(true);
    expect(info.segments[0].voice).toBe('fallback');
  });

  it('rejects when there is no fallback either', async () => {
    const db = makeDb();
    const store = new SceneAudioStore(db);
    const router = {
      run: async () => {
        throw new ProviderError({ code: 'auth', provider: 'edge', message: 'nope' });
      },
    } as unknown as ProviderRouter;
    const service = new NarrationService({
      router,
      store,
      outDir: () => '/out',
      writeFile: async () => undefined,
      mkdirp: async () => undefined,
    });
    await expect(
      service.renderScene({
        projectId: 'p1',
        scene: SCENE,
        settings: { ...BASE_SETTINGS, fallback: null },
      }),
    ).rejects.toMatchObject({ code: 'auth' });
  });
});

describe('narration job', () => {
  it('is resumable per scene: a second identical job reuses the cache', async () => {
    const db = makeDb();
    const store = new JobStore(db);
    const render = vi.fn(async () => ({
      projectId: 'p1',
      sceneIdx: 0,
      scenePath: '/out/scene-01.wav',
      durationSec: 1.2,
      segments: [],
      voiceMode: 'one' as const,
      updatedAt: 1,
    }));
    const service = { renderScene: render } as unknown as NarrationService;
    const engine = new JobEngine({
      store,
      definitions: { 'narration.render': createNarrationJob({ service }) },
      pollMs: 5,
      heartbeatMs: 0,
      backoffBaseMs: 1,
      idleMs: 10,
    });

    const params = {
      projectId: 'p1',
      scenes: [{ idx: 0, chapter: '', narration: 'a', dialogue: [] }],
      settings: BASE_SETTINGS,
    };
    const first = engine.enqueue('narration.render', params as unknown as Record<string, unknown>);
    await engine.runOnce();
    expect(store.get(first)?.status).toBe('done');
    expect(render).toHaveBeenCalledTimes(1);

    const second = engine.enqueue('narration.render', params as unknown as Record<string, unknown>);
    await engine.runOnce();
    expect(store.get(second)?.status).toBe('done');
    expect(store.get(second)?.steps[0].cached).toBe(true);
    expect(render).toHaveBeenCalledTimes(1); // no second render
  });
});

describe('captions job', () => {
  it('transcribes per scene and writes one srt with offsets', async () => {
    const db = makeDb();
    const store = new SceneAudioStore(db);
    const files = new Map<string, string>();
    const scenes = [
      {
        projectId: 'p1',
        sceneIdx: 0,
        scenePath: '/a/scene-1.wav',
        durationSec: 2,
        segments: [],
        voiceMode: 'one' as const,
        updatedAt: 1,
      },
      {
        projectId: 'p1',
        sceneIdx: 1,
        scenePath: '/a/scene-2.wav',
        durationSec: 3,
        segments: [],
        voiceMode: 'one' as const,
        updatedAt: 1,
      },
    ];

    const jobs = new JobStore(db);
    const job = createCaptionsJob({
      store,
      writeFile: async (file, data) => {
        files.set(file, typeof data === 'string' ? data : 'binary');
      },
      readFile: async (file) => files.get(file) ?? '{}',
      exists: async (file) => file === '/bin/whisper' || file === '/m.bin' || files.has(file),
      exec: async () => ({ code: 0, stdout: '', stderr: '' }),
      now: () => 7,
    });

    const engine = new JobEngine({
      store: jobs,
      definitions: { 'captions.export': job },
      pollMs: 5,
      heartbeatMs: 0,
      backoffBaseMs: 1,
      idleMs: 10,
    });

    // whisper.cpp output is pre-seeded per scene (the exec is a no-op fake).
    const captionsDir = path.join('/a', 'p1');
    files.set(
      path.join(captionsDir, 'whisper-01.json'),
      JSON.stringify({
        transcription: [
          {
            text: 'one two',
            offsets: { from: 0, to: 2000 },
            tokens: [
              { text: 'one', offsets: { from: 0, to: 1000 } },
              { text: 'two', offsets: { from: 1000, to: 2000 } },
            ],
          },
        ],
      }),
    );
    files.set(
      path.join(captionsDir, 'whisper-02.json'),
      JSON.stringify({
        transcription: [
          {
            text: 'three',
            offsets: { from: 0, to: 1000 },
            tokens: [{ text: 'three', offsets: { from: 0, to: 1000 } }],
          },
        ],
      }),
    );

    const jobId = engine.enqueue('captions.export', {
      projectId: 'p1',
      scenes,
      whisper: { binPath: '/bin/whisper', modelPath: '/m.bin' },
      outDir: '/a',
    } as unknown as Record<string, unknown>);
    await engine.runOnce();

    expect(jobs.get(jobId)?.status).toBe('done');
    const srt = files.get(path.join(captionsDir, 'captions.srt'));
    expect(srt).toBeDefined();
    expect(srt).toContain('three');
    const captions = store.getCaptions('p1');
    expect(captions?.cueCount).toBeGreaterThan(0);
    expect(captions?.wordCount).toBe(3);
  });
});
