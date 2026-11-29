import { describe, expect, it, vi } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { EntityStore } from '../../src/core/characters/store';
import { CharacterService, placePrompt, portraitPrompt } from '../../src/core/characters/service';
import { createCharactersJob } from '../../src/core/characters/job';
import type { ProviderRouter } from '../../src/core/providers/router';
import type { Catalog } from '../../src/shared/providers';

const CATALOG: Catalog = {
  version: 1,
  currency: 'USD',
  updatedAt: '',
  providers: {
    fal: { label: 'fal', baseUrl: 'https://fal.test', api: 'fal-images', auth: 'bearer', enabled: true },
  },
  offerings: [
    {
      id: 'fal/flux',
      kind: 'image',
      provider: 'fal',
      model: 'fal-ai/flux/schnell',
      label: 'flux',
      enabled: true,
      pricing: { unit: 'image', perUnit: 0.003 },
      capabilities: { kind: 'image', reference: false },
    },
    {
      id: 'fal/kontext',
      kind: 'image',
      provider: 'fal',
      model: 'fal-ai/flux-pro/kontext',
      label: 'kontext',
      enabled: true,
      pricing: { unit: 'image', perUnit: 0.04 },
      capabilities: { kind: 'image', reference: true },
    },
  ],
};

function setup(options: { reference?: boolean } = {}) {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  const store = new EntityStore(db);
  const files = new Map<string, Uint8Array>();
  const requests: { prompt: string; references?: { bytes: Uint8Array }[] }[] = [];
  let call = 0;

  const run = vi.fn(async (request: { prompt: string; references?: { bytes: Uint8Array }[] }) => {
    requests.push({ prompt: request.prompt, references: request.references });
    call += 1;
    const model = options.reference ? 'fal-ai/flux-pro/kontext' : 'fal-ai/flux/schnell';
    const provider = call % 2 === 0 ? 'fal' : 'pixabay';
    return {
      provider,
      model: model + (call % 3 === 0 ? '-v2' : ''),
      binary: { bytes: new Uint8Array([1, 2, 3, call]), mime: 'image/png' },
      asset: { meta: {} },
      usage: {},
      cost: { estimated: 0.003, actual: 0.003, currency: 'USD' },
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
      offering: options.reference ? CATALOG.offerings[1] : CATALOG.offerings[0],
      estimate: { amount: 0.003, currency: 'USD', breakdown: [] },
    }),
  } as unknown as ProviderRouter;

  const service = new CharacterService({
    store,
    router,
    outDir: () => '/out',
    saveFile: async (file, bytes) => {
      files.set(file, bytes);
    },
    mkdirp: async () => undefined,
    readFile: async () => new Uint8Array([9, 9]),
    isImageReady: () => true,
    now: () => 100,
  });
  return { store, service, files, requests, run };
}

describe('entity store', () => {
  it('keeps one profile per name and updates the description in place', () => {
    const { store } = setup();
    const first = store.upsertProfile({ projectId: 'p1', type: 'character', name: 'Mara', description: 'old', now: 1 });
    const again = store.upsertProfile({ projectId: 'p1', type: 'character', name: 'mara', description: 'new', now: 2 });
    expect(again.id).toBe(first.id);
    expect(again.description).toBe('new');
    expect(store.listProfiles('p1', 'character')).toHaveLength(1);
  });

  it('replaces one asset without touching the others', () => {
    const { store } = setup();
    const profile = store.upsertProfile({ projectId: 'p1', type: 'character', name: 'Mara', description: 'x', now: 1 });
    const base = {
      entityId: profile.id,
      projectId: 'p1',
      type: 'character' as const,
      scope: 'project' as const,
      prompt: 'p',
      width: null,
      height: null,
      createdAt: 1,
    };
    store.putAsset({
      ...base,
      id: 'a1',
      kind: 'face',
      variant: 'neutral',
      path: '/a.png',
      provider: 'fal',
      model: 'm1',
    });
    store.putAsset({
      ...base,
      id: 'a2',
      kind: 'face',
      variant: 'happy',
      path: '/b.png',
      provider: 'openrouter',
      model: 'm2',
    });
    store.putAsset({
      ...base,
      id: 'a3',
      kind: 'face',
      variant: 'neutral',
      path: '/c.png',
      provider: 'fal',
      model: 'm3',
    });

    const assets = store.listAssets(profile.id);
    expect(assets).toHaveLength(2);
    const neutral = assets.find((asset) => asset.variant === 'neutral');
    const happy = assets.find((asset) => asset.variant === 'happy');
    expect(neutral?.model).toBe('m3');
    expect(happy?.model).toBe('m2');
  });

  it('picking a portrait drops the other candidates', () => {
    const { store } = setup();
    const profile = store.upsertProfile({ projectId: 'p1', type: 'character', name: 'Mara', description: 'x', now: 1 });
    const base = {
      entityId: profile.id,
      projectId: 'p1',
      type: 'character' as const,
      scope: 'project' as const,
      kind: 'portrait',
      prompt: 'p',
      provider: 'fal',
      model: 'm',
      width: null,
      height: null,
      createdAt: 1,
    };
    store.putAsset({ ...base, id: 'c1', variant: 'candidate-1', path: '/1.png' });
    store.putAsset({ ...base, id: 'c2', variant: 'candidate-2', path: '/2.png' });
    store.pickPortrait(profile.id, 'c2');
    const portraits = store.listAssets(profile.id);
    expect(portraits).toHaveLength(1);
    expect(portraits[0].variant).toBe('chosen');
  });

  it('promotes a profile and its assets into another scope', () => {
    const { store } = setup();
    const profile = store.upsertProfile({ projectId: 'p1', type: 'character', name: 'Mara', description: 'x', now: 1 });
    store.putAsset({
      id: 'a1',
      entityId: profile.id,
      projectId: 'p1',
      type: 'character',
      scope: 'project',
      kind: 'portrait',
      variant: 'chosen',
      path: '/a.png',
      provider: 'fal',
      model: 'm',
      prompt: 'p',
      width: null,
      height: null,
      createdAt: 1,
    });
    const promoted = store.promote(profile.id, 'library', null, 5);
    expect(promoted?.scope).toBe('library');
    expect(promoted?.id).not.toBe(profile.id);
    expect(store.listAssets(promoted?.id ?? '')).toHaveLength(1);
    // The original stays untouched.
    expect(store.getProfile(profile.id)?.scope).toBe('project');
    expect(store.listAssets(profile.id)).toHaveLength(1);
  });
});

describe('character service', () => {
  it('generates 4 portrait candidates as separate assets with their own model', async () => {
    const { service, store, files } = setup();
    service.syncFromScript('p1', [{ name: 'Mara', description: 'a keeper' }], []);
    const profile = store.listProfiles('p1', 'character')[0];

    for (let i = 1; i <= 4; i++) await service.generatePortrait(profile, i);

    const portraits = store.listAssets(profile.id);
    expect(portraits).toHaveLength(4);
    expect(files.size).toBe(4);
    expect(new Set(portraits.map((a) => a.model)).size).toBeGreaterThan(1);
  });

  it('uses the chosen portrait as a reference only when the model supports it', async () => {
    const withRef = setup({ reference: true });
    withRef.service.syncFromScript('p1', [{ name: 'Mara', description: 'a keeper' }], []);
    const profileA = withRef.store.listProfiles('p1', 'character')[0];
    const chosen = await withRef.service.generatePortrait(profileA, 1);
    withRef.store.pickPortrait(profileA.id, chosen.asset.id);
    const resultWithRef = await withRef.service.generateFace(profileA, 'neutral');
    expect(withRef.requests.at(-1)?.references?.length).toBe(1);
    expect(resultWithRef.warnings).toEqual([]);

    const withoutRef = setup({ reference: false });
    withoutRef.service.syncFromScript('p1', [{ name: 'Mara', description: 'a keeper' }], []);
    const profileB = withoutRef.store.listProfiles('p1', 'character')[0];
    const picked = await withoutRef.service.generatePortrait(profileB, 1);
    withoutRef.store.pickPortrait(profileB.id, picked.asset.id);
    const resultNoRef = await withoutRef.service.generateFace(profileB, 'neutral');

    expect(withoutRef.requests.at(-1)?.references?.length).toBe(0);
    expect(resultNoRef.warnings[0]).toMatch(/no reference-image support/);
  });

  it('regenerating one asset never changes another asset model', async () => {
    const { service, store } = setup();
    service.syncFromScript('p1', [{ name: 'Mara', description: 'a keeper' }], []);
    const profile = store.listProfiles('p1', 'character')[0];
    const neutral = await service.generateFace(profile, 'neutral');
    const happy = await service.generateFace(profile, 'happy');
    const happyModel = happy.asset.model;

    await service.regenerate(neutral.asset.id);
    const assets = store.listAssets(profile.id);
    const happyAfter = assets.find((asset) => asset.variant === 'happy');
    expect(happyAfter?.model).toBe(happyModel);
  });

  it('uses the uploaded photo as a reference for portrait candidates', async () => {
    const { service, store, requests } = setup({ reference: true });
    service.syncFromScript('p1', [{ name: 'Mara', description: 'a keeper' }], []);
    const profile = store.listProfiles('p1', 'character')[0];
    service.setPhoto(profile.id, '/photos/mara.png');

    await service.generatePortrait(service.findProfile(profile.id) ?? profile, 1);
    expect(requests.at(-1)?.references).toHaveLength(1);
  });

  it('keeps references when regenerating a sheet picture', async () => {
    const { service, store, requests } = setup({ reference: true });
    service.syncFromScript('p1', [{ name: 'Mara', description: 'a keeper' }], []);
    const profile = store.listProfiles('p1', 'character')[0];
    const chosen = await service.generatePortrait(profile, 1);
    store.pickPortrait(profile.id, chosen.asset.id);
    const face = await service.generateFace(profile, 'neutral');
    expect(requests.at(-1)?.references).toHaveLength(1);

    await service.regenerate(face.asset.id);
    expect(requests.at(-1)?.references).toHaveLength(1);
  });

  it('builds references for a scene from faces and the place sheet', async () => {
    const { service, store } = setup({ reference: true });
    service.syncFromScript(
      'p1',
      [{ name: 'Mara', description: 'a keeper' }],
      [{ name: 'Harbor', description: 'an outdoor harbor' }],
    );
    const character = store.listProfiles('p1', 'character')[0];
    const place = store.listProfiles('p1', 'place')[0];

    const chosen = await service.generatePortrait(character, 1);
    store.pickPortrait(character.id, chosen.asset.id);
    await service.generateFace(character, 'neutral');
    await service.generatePlaceAngle(place, 'angle-1');

    const references = service.referencesForScene('p1', ['Mara'], 'Harbor');
    expect(references).toHaveLength(2);
    expect(references[0].label).toBe('Mara');
    expect(references[1].label).toBe('Harbor');
    expect(service.referenceSupport()).toBe(true);
  });

  it('gives each enqueue its own cache key but keeps resume stable', () => {
    const { service } = setup();
    const job = createCharactersJob(service);
    const keysFor = (nonce: string) =>
      job.build({ projectId: 'p1', entityId: 'e1', action: 'portraits', nonce }).map((step) => step.cacheKey);

    const first = keysFor('run-a');
    expect(keysFor('run-a')).toEqual(first);
    expect(keysFor('run-b')).not.toEqual(first);
    expect(first).toHaveLength(4);
  });

  it('writes descriptive prompts', () => {
    const profile = {
      id: '1',
      projectId: 'p1',
      type: 'character' as const,
      name: 'Mara',
      description: 'a calm keeper with a grey braid',
      scope: 'project' as const,
      seasonId: null,
      placeKind: null,
      photoPath: null,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(portraitPrompt(profile, 2)).toContain('Mara: a calm keeper');
    expect(placePrompt({ ...profile, type: 'place', placeKind: 'outdoor' }, 'angle-2')).toContain('outdoor');
  });
});
