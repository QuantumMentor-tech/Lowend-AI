import { describe, expect, it, vi } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { VisualStore } from '../../src/core/visuals/store';
import { fillGroup, fillPlan, saveUploadedAsset, visualHash, type VisualDeps } from '../../src/core/visuals/service';
import { planVisuals } from '../../src/core/visuals/pacing';
import { pixabayAdapter, pexelsAdapter } from '../../src/core/providers/stock/stock';
import { falImageAdapter, openRouterImageAdapter } from '../../src/core/providers/image/images';
import { ProviderError } from '../../src/core/providers/errors';
import type { ProviderRouter } from '../../src/core/providers/router';
import type { FetchLike, ProviderCallContext } from '../../src/core/providers/types';
import type { Catalog } from '../../src/shared/providers';
import type { VisualSettings } from '../../src/shared/visuals';

const SETTINGS: VisualSettings = { pacing: 'normal', source: 'auto', aspect: '16:9', mood: 'calm' };
const SCENES = [
  { idx: 0, chapter: 'One', narration: 'A lighthouse in fog.', imgPrompt: '', mood: '' },
  { idx: 1, chapter: 'One', narration: 'The lamp goes out.', imgPrompt: '', mood: '' },
  { idx: 2, chapter: 'Two', narration: 'Morning.', imgPrompt: 'a red door in the rain', mood: '' },
];

function setup(routerOverride?: Partial<{ run: (request: unknown) => Promise<unknown> }>) {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  const store = new VisualStore(db);
  const files = new Map<string, Uint8Array>();
  const run = vi.fn(async (request: { kind: string }) => {
    if (routerOverride?.run) return routerOverride.run(request);
    return {
      binary: { bytes: new Uint8Array([1, 2, 3, 4]), mime: 'image/jpeg' },
      asset: {
        uri: 'https://example.test/a.jpg',
        meta: {
          license: request.kind === 'stock' ? 'Pixabay Content License' : 'AI generated — test',
          sourceUrl: request.kind === 'stock' ? 'https://pixabay.com/photos/x-1/' : null,
          width: 1280,
          height: 720,
        },
      },
      provider: request.kind === 'stock' ? 'pixabay' : 'fal',
      model: request.kind === 'stock' ? 'photo' : 'flux',
      usage: {},
      cost: { estimated: 0, actual: 0, currency: 'USD' },
      attempts: 1,
      durationMs: 1,
      offeringId: 'x',
      attemptLog: [],
    };
  });

  const router = {
    run,
    estimate: () => ({
      available: true,
      offering: { provider: 'fal', model: 'fal-ai/flux/schnell' },
      estimate: { amount: 0.003, currency: 'USD', breakdown: [] },
    }),
  } as unknown as ProviderRouter;

  const deps: VisualDeps = {
    store,
    router,
    outDir: (projectId) => '/out/' + projectId,
    saveFile: async (file, bytes) => {
      files.set(file, bytes);
    },
    mkdirp: async () => undefined,
    available: { stock: true, ai: true },
    now: () => 100,
  };
  return { deps, store, files, run };
}

describe('visual store', () => {
  it('records licence, source URL and prompt hash per group', () => {
    const { deps, store } = setup();
    const plan = planVisuals(SCENES, SETTINGS);
    return fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS }).then((assets) => {
      expect(assets).toHaveLength(plan.pictureCount);
      const stored = store.list('p1');
      expect(stored).toHaveLength(plan.pictureCount);
      expect(stored[0].license).toBe('Pixabay Content License');
      expect(stored[0].sourceUrl).toContain('pixabay.com');
      expect(stored[0].promptHash).toHaveLength(64);
      expect(stored[0].width).toBe(1280);
    });
  });
});

describe('filling a plan', () => {
  it('writes one file per picture and never leaves a scene behind', async () => {
    const { deps, files } = setup();
    const plan = planVisuals(SCENES, SETTINGS);
    const assets = await fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS });

    expect(assets).toHaveLength(plan.pictureCount);
    expect(files.size).toBe(plan.pictureCount);
    // 3 scenes at normal pacing: 2 pictures (one covers 2 scenes).
    expect(plan.pictureCount).toBe(2);
    for (const scene of SCENES) {
      const mapping = plan.sceneMap[scene.idx];
      expect(assets.some((asset) => asset.groupIndex === mapping.group)).toBe(true);
    }
  });

  it('reuses the prompt-hash cache on a second run', async () => {
    const { deps, run } = setup();
    const plan = planVisuals(SCENES, SETTINGS);
    await fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS });
    expect(run).toHaveBeenCalledTimes(2);

    await fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS });
    expect(run).toHaveBeenCalledTimes(2); // both pictures came from the cache
  });

  it('regenerate bypasses the cache', async () => {
    const { deps, run } = setup();
    const plan = planVisuals(SCENES, SETTINGS);
    await fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS });
    await fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS, force: true });
    expect(run).toHaveBeenCalledTimes(4);
  });

  it('falls back from stock to AI in auto mode', async () => {
    const { deps } = setup({
      run: async (request) => {
        if ((request as { kind: string }).kind === 'stock') {
          throw new ProviderError({ code: 'quota', provider: 'pixabay', message: 'quota', retryable: false });
        }
        return {
          binary: { bytes: new Uint8Array([9]), mime: 'image/png' },
          asset: { meta: { license: 'AI generated — test', sourceUrl: null } },
          provider: 'fal',
          model: 'flux',
          usage: {},
          cost: { estimated: 0.003, actual: 0.003, currency: 'USD' },
          attempts: 1,
          durationMs: 1,
          offeringId: 'x',
          attemptLog: [],
        };
      },
    });
    const plan = planVisuals(SCENES, SETTINGS);
    const assets = await fillPlan(deps, { projectId: 'p1', plan, settings: SETTINGS });
    expect(assets.every((asset) => asset.source === 'ai')).toBe(true);
    expect(assets[0].provider).toBe('fal');
  });

  it('records uploaded files as user-supplied', async () => {
    const { deps, store, run } = setup();
    const plan = planVisuals(SCENES, SETTINGS);
    const asset = await saveUploadedAsset(deps, {
      projectId: 'p1',
      group: plan.groups[0],
      bytes: new Uint8Array([7, 7, 7]),
      mime: 'image/png',
      fileName: 'my-photo.png',
    });
    expect(asset.source).toBe('upload');
    expect(asset.license).toContain('User-supplied');
    expect(store.list('p1')[0].model).toBe('my-photo.png');
    expect(await fillGroup(deps, { projectId: 'p1', group: plan.groups[0], settings: SETTINGS })).toEqual(asset);
    expect(run).not.toHaveBeenCalled();
  });

  it('hashes the same prompt to the same key', () => {
    expect(visualHash(['stock', 'a door', '16:9'])).toBe(visualHash(['stock', 'a door', '16:9']));
    expect(visualHash(['stock', 'a door'])).not.toBe(visualHash(['ai', 'a door']));
  });
});

describe('reference sheets', () => {
  const REFERENCES = [{ path: '/out/sheets/mara.png', mime: 'image/png', label: 'Mara' }];

  function referenceSetup(referenceSupport: boolean) {
    const { deps, store } = setup();
    const requests: { references?: { bytes: Uint8Array }[]; options?: { preferReference?: boolean } }[] = [];
    const run = vi.fn(async (request: { kind: string; references?: { bytes: Uint8Array }[] }, options?: unknown) => {
      requests.push({
        references: request.references,
        options: options as { preferReference?: boolean } | undefined,
      });
      return {
        binary: { bytes: new Uint8Array([1, 2, 3, 4]), mime: 'image/jpeg' },
        asset: { meta: { license: 'AI generated — test', sourceUrl: null, width: 1024, height: 1024 } },
        provider: 'fal',
        model: referenceSupport ? 'fal-ai/flux-pro/kontext' : 'fal-ai/flux/schnell',
        usage: {},
        cost: { estimated: 0.003, actual: 0.003, currency: 'USD' },
        attempts: 1,
        durationMs: 1,
        offeringId: 'x',
        attemptLog: [],
      };
    });
    const estimate = vi.fn((request: unknown, meta?: { preferReference?: boolean }) => {
      void request;
      void meta;
      // A cheap text-only model comes first; the reference model is only found
      // when the caller asks for reference-capable offerings.
      return referenceSupport
        ? {
            available: true,
            offering: { provider: 'fal', model: 'fal-ai/flux-pro/kontext', capabilities: { reference: true } },
            estimate: { amount: 0.04, currency: 'USD', breakdown: [] },
          }
        : {
            available: true,
            offering: { provider: 'fal', model: 'fal-ai/flux/schnell', capabilities: { reference: false } },
            estimate: { amount: 0.003, currency: 'USD', breakdown: [] },
          };
    });
    const router = { run, estimate } as unknown as ProviderRouter;
    const withFiles: VisualDeps = { ...deps, router, readFile: async () => new Uint8Array([5, 5]) };
    return { deps: withFiles, estimate, requests, store };
  }

  it('asks for reference-capable offerings and sends the sheets', async () => {
    const { deps, estimate, requests } = referenceSetup(true);
    const plan = planVisuals(SCENES, { ...SETTINGS, source: 'ai' });
    const asset = await fillGroup(deps, {
      projectId: 'p1',
      group: plan.groups[0],
      settings: { ...SETTINGS, source: 'ai' },
      references: REFERENCES,
    });

    expect(estimate).toHaveBeenCalledWith(expect.anything(), { preferReference: true });
    expect(requests[0].references).toHaveLength(1);
    expect(requests[0].options?.preferReference).toBe(true);
    expect(asset.warnings ?? []).toEqual([]);
  });

  it('falls back to text only and stores the warning when no model takes references', async () => {
    const { deps, requests, store } = referenceSetup(false);
    const plan = planVisuals(SCENES, { ...SETTINGS, source: 'ai' });
    const asset = await fillGroup(deps, {
      projectId: 'p1',
      group: plan.groups[0],
      settings: { ...SETTINGS, source: 'ai' },
      references: REFERENCES,
    });

    expect(requests[0].references).toEqual([]);
    expect(asset.warnings?.[0]).toMatch(/does not support reference images/);
    expect(store.get('p1', 0)?.warnings?.[0]).toMatch(/does not support reference images/);
  });
});

/* ------------------------------------------------------------------ adapters */

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '',
  providers: {
    pixabay: { label: 'Pixabay', baseUrl: 'https://pix.test', api: 'pixabay', auth: 'bearer', enabled: true },
    pexels: { label: 'Pexels', baseUrl: 'https://pex.test/v1', api: 'pexels', auth: 'bearer', enabled: true },
    openrouter: {
      label: 'OpenRouter',
      baseUrl: 'https://or.test/api/v1',
      api: 'openrouter-responses',
      auth: 'bearer',
      enabled: true,
    },
    fal: { label: 'fal', baseUrl: 'https://fal.test', api: 'fal-images', auth: 'bearer', enabled: true },
  },
  offerings: [
    {
      id: 'pix/photo',
      kind: 'stock',
      provider: 'pixabay',
      model: 'photo',
      label: 'Pixabay',
      enabled: true,
      pricing: { unit: 'clip', perUnit: 0 },
      capabilities: { kind: 'stock' },
    },
    {
      id: 'pex/photo',
      kind: 'stock',
      provider: 'pexels',
      model: 'photo',
      label: 'Pexels',
      enabled: true,
      pricing: { unit: 'clip', perUnit: 0 },
      capabilities: { kind: 'stock' },
    },
    {
      id: 'or/image',
      kind: 'image',
      provider: 'openrouter',
      api: 'openrouter-images',
      endpoint: '/images/generations',
      model: 'm',
      label: 'OR',
      enabled: true,
      pricing: { unit: 'image', perUnit: 0.04 },
      capabilities: { kind: 'image' },
    },
    {
      id: 'fal/image',
      kind: 'image',
      provider: 'fal',
      model: 'fal-ai/flux/schnell',
      label: 'fal',
      enabled: true,
      pricing: { unit: 'image', perUnit: 0.003 },
      capabilities: { kind: 'image' },
    },
  ],
};

function context(providerId: keyof typeof CATALOG.providers, fetch: FetchLike): ProviderCallContext {
  return {
    offering: CATALOG.offerings.find((o) => o.provider === providerId)!,
    provider: CATALOG.providers[providerId],
    apiKey: 'secret',
    signal: new AbortController().signal,
    fetch,
    now: () => 1,
    requestId: 'r',
    meta: { projectId: 'p' },
  };
}

const IMAGE_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function jsonFetch(
  status: number,
  body: string,
  bytes = IMAGE_BYTES,
  calls: { url: string; init: { headers: Record<string, string> } }[] = [],
) {
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const isDownload = /.(jpg|png|webp)/i.test(url) && init.method === 'GET';
    return {
      ok: status < 400,
      status,
      text: async () => (isDownload ? '' : body),
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    };
  };
  return { fn, calls };
}

describe('stock adapters', () => {
  it('Pixabay records the licence and source page', async () => {
    const calls: { url: string; init: { headers: Record<string, string> } }[] = [];
    const { fn } = jsonFetch(
      200,
      JSON.stringify({
        hits: [
          {
            id: 1,
            pageURL: 'https://pixabay.com/photos/lighthouse-1/',
            largeImageURL: 'https://pixabay.test/large.jpg',
            imageWidth: 1920,
            imageHeight: 1080,
            user: 'someone',
            tags: 'lighthouse, fog',
          },
        ],
      }),
      IMAGE_BYTES,
      calls,
    );

    const result = await pixabayAdapter.run({ kind: 'stock', query: 'lighthouse' }, context('pixabay', fn));
    expect(result.binary?.bytes).toEqual(IMAGE_BYTES);
    expect(result.asset?.meta).toMatchObject({
      license: 'Pixabay Content License',
      sourceUrl: 'https://pixabay.com/photos/lighthouse-1/',
      width: 1920,
      reuseAllowed: true,
    });
    expect(calls[0].url).toContain('q=lighthouse');
    expect(calls[0].url).toContain('key=secret');
  });

  it('Pixabay refuses a result without a source page', async () => {
    const { fn } = jsonFetch(200, JSON.stringify({ hits: [{ largeImageURL: 'https://x.test/a.jpg' }] }));
    await expect(pixabayAdapter.run({ kind: 'stock', query: 'x' }, context('pixabay', fn))).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('Pexels sends the API key and records the licence', async () => {
    const calls: { url: string; init: { headers: Record<string, string> } }[] = [];
    const { fn } = jsonFetch(
      200,
      JSON.stringify({
        photos: [
          {
            id: 2,
            url: 'https://www.pexels.com/photo/x-2/',
            photographer: 'A Person',
            alt: 'a lighthouse',
            width: 2000,
            height: 1200,
            src: { large2x: 'https://pexels.test/large.jpg' },
          },
        ],
      }),
      IMAGE_BYTES,
      calls,
    );
    const result = await pexelsAdapter.run({ kind: 'stock', query: 'lighthouse' }, context('pexels', fn));
    expect(calls[0].init.headers.Authorization).toBe('secret');
    expect(result.asset?.meta).toMatchObject({
      license: 'Pexels License',
      sourceUrl: 'https://www.pexels.com/photo/x-2/',
      reuseAllowed: true,
    });
  });

  it('surfaces an empty search clearly', async () => {
    const { fn } = jsonFetch(200, JSON.stringify({ hits: [] }));
    await expect(pixabayAdapter.run({ kind: 'stock', query: 'nothing' }, context('pixabay', fn))).rejects.toMatchObject(
      { code: 'bad_request' },
    );
  });
});

describe('image adapters', () => {
  it('OpenRouter posts to the catalog endpoint and decodes b64', async () => {
    const calls: { url: string; init: { headers: Record<string, string>; body?: string } }[] = [];
    const b64 = Buffer.from(IMAGE_BYTES).toString('base64');
    const { fn } = jsonFetch(200, JSON.stringify({ data: [{ b64_json: b64 }] }), IMAGE_BYTES, calls as never);
    const result = await openRouterImageAdapter.run(
      { kind: 'image', prompt: 'a lighthouse', aspect: '16:9' },
      context('openrouter', fn),
    );
    expect(result.binary?.bytes).toEqual(IMAGE_BYTES);
    const [call] = calls as { url: string; init: { body?: string; headers: Record<string, string> } }[];
    expect(call.url).toBe('https://or.test/api/v1/images/generations');
    expect(call.init.headers.Authorization).toBe('Bearer secret');
    expect(JSON.parse(call.init.body ?? '{}')).toMatchObject({ model: 'm', prompt: 'a lighthouse', n: 1 });
  });

  it('fal posts to {baseUrl}/{model} with the Key header and follows the URL', async () => {
    const calls: { url: string; init: { headers: Record<string, string>; body?: string } }[] = [];
    const { fn } = jsonFetch(
      200,
      JSON.stringify({ images: [{ url: 'https://fal.test/out.jpg' }] }),
      IMAGE_BYTES,
      calls as never,
    );
    const result = await falImageAdapter.run({ kind: 'image', prompt: 'a door', aspect: '9:16' }, context('fal', fn));
    expect(result.binary?.bytes).toEqual(IMAGE_BYTES);
    const [call] = calls as { url: string; init: { headers: Record<string, string>; body?: string } }[];
    expect(call.url).toBe('https://fal.test/fal-ai/flux/schnell');
    expect(call.init.headers.Authorization).toBe('Key secret');
    expect(JSON.parse(call.init.body ?? '{}').image_size).toBe('portrait_16_9');
  });
});
