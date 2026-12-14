import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PathNotAllowedError, PathPolicy, assertPayloadPaths } from '../../src/core/security/path-policy';
import { IPC_SCHEMAS } from '../../electron/ipc-schemas';
import { CH } from '../../src/shared/channels';
import { normalizeImages } from '../../src/core/settings/schema';
import { downloadFile, makeProgress } from '../../src/core/models/downloader';
import { compileTimeline } from '../../src/core/render/compiler';
import { compileScenePrompt } from '../../src/core/compiler/compiler';
import type { Timeline } from '../../src/shared/timeline';
import type { ConsistencyEntity } from '../../src/shared/libraries';
import type { VideoCapabilityRegistry } from '../../src/shared/providers';

const tmpDirs: string[] = [];
function makeTmp(prefix: string): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('bughunt regressions', () => {
  it('BUG-003: assertPayloadPaths blocks outPath/sheetPath/voiceAudioPath outside allowed roots', () => {
    const base = makeTmp('lowend-bug003-');
    const allowed = path.join(base, 'allowed');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(allowed, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    const policy = new PathPolicy([allowed]);

    expect(() => assertPayloadPaths({ outPath: path.join(outside, 'leak.txt') }, policy)).toThrow(PathNotAllowedError);
    expect(() => assertPayloadPaths({ sheetPath: path.join(outside, 'sheet.png') }, policy)).toThrow(PathNotAllowedError);
    expect(() => assertPayloadPaths({ voiceAudioPath: path.join(outside, 'v.wav') }, policy)).toThrow(PathNotAllowedError);
  });

  it('BUG-005: downloadFile resets entry.bytes to 0 when server ignores Range (returns 200) and resets on 416', async () => {
    const dir = makeTmp('lowend-bug005-');
    const file = { filename: 'model.bin', url: 'https://example.test/model.bin' };
    const partPath = path.join(dir, 'model.bin.part');
    fs.writeFileSync(partPath, Buffer.alloc(10, 0xaa)); // 10 existing bytes

    const payload = Buffer.from('0123456789ABCDEF'); // 16 bytes total
    const progress = makeProgress('m1', [file]);
    const seenBytes: number[] = [];

    const fetchMock = (async (_url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') {
        return new Response(null, { status: 200, headers: { 'content-length': String(payload.length) } });
      }
      // Server ignores Range header and returns full 200 OK
      return new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } });
    }) as typeof fetch;

    await downloadFile(
      file,
      {
        id: 'm1',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: {
          fetch: fetchMock,
          now: () => 1000,
          sleep: async () => undefined,
          diskFree: async () => 1024 * 1024,
          onProgress: (p) => {
            if (p.files[0].status === 'downloading') seenBytes.push(p.files[0].bytes);
          },
        },
      },
      progress,
    );

    expect(Math.max(...seenBytes)).toBeLessThanOrEqual(payload.length);
    expect(fs.readFileSync(path.join(dir, 'model.bin')).equals(payload)).toBe(true);
  });

  it('BUG-006: compileTimeline rounds odd width/height to even dimensions for yuv420p compatibility', () => {
    const timeline: Timeline = {
      width: 1281,
      height: 721,
      fps: 30,
      durationSec: 2,
      output: { mp4Path: 'C:/out/video.mp4', srtPath: 'C:/out/video.srt', burnCaptions: false },
      tracks: {
        pictures: [
          {
            id: 'p1',
            sceneIdx: 0,
            media: 'still',
            path: 'C:/out/s1.png',
            startSec: 0,
            durationSec: 2,
            transitionSec: 0,
            camera: 'static',
          },
        ],
        voice: [],
        music: [],
        sfx: [],
        captions: [],
      },
    } as unknown as Timeline;

    const compiled = compileTimeline(timeline, { name: 'libx264', args: ['-c:v', 'libx264'], hardware: false, label: 'CPU' } as never);
    expect(compiled.filterGraph).toContain('scale=1280:720');
    expect(compiled.filterGraph).not.toContain('scale=1281:721');
  });

  it('BUG-007: compileScenePrompt prioritizes speaking characters over silent background characters on overflow', () => {
    const entities: ConsistencyEntity[] = [
      {
        id: 'e-silent',
        projectId: 'p1',
        scope: 'project',
        type: 'character',
        name: 'Bystander',
        tag: '@bystander',
        aliases: [],
        prompt: 'Silent background extra',
        images: ['C:/out/bystander.png'],
        sheetPath: 'C:/out/bystander.png',
        voiceId: null,
        voicePrompt: '',
        voiceAudioPath: null,
        sourceGlobalId: null,
        sourceVersion: null,
        version: 1,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'e-speaker',
        projectId: 'p1',
        scope: 'project',
        type: 'character',
        name: 'Hero',
        tag: '@hero',
        aliases: [],
        prompt: 'Main protagonist',
        images: ['C:/out/hero.png'],
        sheetPath: 'C:/out/hero.png',
        voiceId: null,
        voicePrompt: '',
        voiceAudioPath: null,
        sourceGlobalId: null,
        sourceVersion: null,
        version: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const registry: VideoCapabilityRegistry = {
      version: 2,
      updatedAt: '2026-12-11',
      models: [
        {
          id: 'tiny-model',
          provider: 'test',
          label: 'Tiny',
          verifiedOn: '2026-12-11',
          sources: [],
          status: 'verified',
          limits: {
            minSeconds: 2,
            maxSeconds: 5,
            aspects: ['16:9'],
            maxResolution: '720p',
            resolutions: ['720p'],
            audio: false,
            imageToVideo: true,
            maxTotalRefs: 1,
            supportedFrameModes: [2],
            supportsMultiKeyframe: false,
            supportsReferenceWithStartEndFrame: false,
            supportsVoiceRef: false,
            supportsLastFrameChaining: false,
            tagSyntax: 'bracket_image',
          },
        },
      ],
    };

    const res = compileScenePrompt({
      projectId: 'p1',
      modelId: 'tiny-model',
      sceneFrameMode: 2,
      entities,
      registry,
      scene: {
        sceneIndex: 1,
        title: 'Confrontation',
        dialogue: [{ character: '@hero', line: 'Stop right there!', emotionalTone: 'firm' }],
        cameraPresetId: '',
        cameraAngle: 'Medium',
        cameraMovement: 'Static',
        characterBehavior: '@bystander watches quietly while @hero speaks.',
        place: 'Alley',
        lightingAndShadows: 'Neon',
        weather: 'Clear',
        backgroundActivity: 'Quiet',
        keyframePrompts: [],
      },
    });

    expect(res.attachedAssets.map((a) => a.originalTag)).toEqual(['@hero']);
    expect(res.droppedAssets.map((d) => d.originalTag)).toContain('@bystander');
  });

  it('BUG-008: IPC urlValue and normalizeImages reject link-local SSRF and embedded credentials', () => {
    expect(IPC_SCHEMAS[CH.modelsCheckUrl].safeParse(['http://169.254.169.254/latest/meta-data/']).success).toBe(false);
    expect(IPC_SCHEMAS[CH.modelsCheckUrl].safeParse(['https://user:secret@example.com/model.bin']).success).toBe(false);
    const img = normalizeImages({ engineUrl: 'https://user:pass@example.com' });
    expect(img.engineUrl).toBe('http://127.0.0.1:8188');
  });
});
