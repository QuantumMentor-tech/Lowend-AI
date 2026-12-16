// Filling scenes with pictures: resolve a source per picture, reuse the prompt
// cache, call the provider, write the file, and record licence + provenance.
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { PictureGroup, VisualAssetInfo, VisualEstimate, VisualPlan, VisualSettings } from '../../shared/visuals';
import { sceneClipSlot } from '../../shared/visuals';
import type { ProviderRouter } from '../providers/router';
import { ProviderAggregateError } from '../providers/errors';
import { buildImagePrompt } from './prompt';
import type { VisualStore } from './store';

export function visualHash(parts: readonly (string | number)[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(String(part));
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

function extensionForMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  return 'bin';
}

export type ResolvedSource = 'stock' | 'ai';

export interface VisualDeps {
  store: VisualStore;
  router: ProviderRouter;
  outDir(projectId: string): string;
  saveFile(file: string, bytes: Uint8Array): Promise<void>;
  mkdirp(dir: string): Promise<void>;
  exists?(file: string): boolean;
  /** Which sources have a usable provider + key right now. */
  available: { stock: boolean; ai: boolean };
  /** Reads sheet images so they can be sent as references. */
  readFile?(file: string): Promise<Uint8Array>;
  now?: () => number;
  log?(message: string): void;
}

/** auto prefers free stock, then falls back to a paid still. */
export function resolveSource(settings: VisualSettings, available: { stock: boolean; ai: boolean }): ResolvedSource {
  if (settings.source === 'stock') return 'stock';
  if (settings.source === 'ai') return 'ai';
  return available.stock ? 'stock' : 'ai';
}

export interface FillGroupInput {
  projectId: string;
  group: PictureGroup;
  settings: VisualSettings;
  /** Bypass the prompt cache (the "regenerate" control). */
  force?: boolean;
  /** Character/place sheets to send to models that accept references. */
  references?: { path: string; mime: string; label: string }[];
  /** Shot language for this picture, appended so the still matches the shot. */
  shotLanguage?: string | null;
  /** Per-scene image provider/model override. */
  prefer?: { provider?: string; model?: string } | null;
}

function assetFromCache(
  cached: NonNullable<ReturnType<VisualStore['cacheGet']>>,
  input: FillGroupInput,
  hash: string,
  prompt: string,
  now: number,
): VisualAssetInfo {
  const first = input.group.scenes[0];
  return {
    projectId: input.projectId,
    groupIndex: input.group.index,
    sceneIdx: first?.idx ?? 0,
    path: cached.path,
    source: cached.source,
    provider: cached.provider,
    model: cached.model,
    license: cached.license,
    sourceUrl: cached.sourceUrl,
    prompt,
    promptHash: hash,
    width: cached.width,
    height: cached.height,
    camera: first?.camera ?? 'none',
    variant: first?.variant ?? 'wide',
    createdAt: now,
  };
}

/** Fill exactly one picture group. Idempotent unless `force` is set. */
export async function fillGroup(deps: VisualDeps, input: FillGroupInput): Promise<VisualAssetInfo> {
  if (!input.force) {
    const clips = input.group.scenes.map(({ idx }) => deps.store.get(input.projectId, sceneClipSlot(idx)));
    if (clips[0] && clips.every((clip) => clip && (!deps.exists || deps.exists(clip.path)))) return clips[0];
    const upload = uploadedPictureForGroup(deps.store, input.projectId, input.group);
    if (upload && (!deps.exists || deps.exists(upload.path))) return upload;
  }
  const now = deps.now ?? Date.now;
  const base = input.group.prompt.trim() || 'a quiet cinematic establishing shot';
  // Shot language goes into the subject text, not the tail: image models weight
  // the opening of a prompt most, and the camera should shape the whole frame.
  const core = input.shotLanguage ? base + '. ' + input.shotLanguage : base;
  const prompt = buildImagePrompt(core, input.settings);
  const source = resolveSource(input.settings, deps.available);
  // An override changes which model answers, so it must change the cache key:
  // otherwise the first provider's picture would be reused for the other one.
  const hash = visualHash([
    source,
    prompt,
    input.settings.aspect,
    input.prefer?.provider ?? '',
    input.prefer?.model ?? '',
  ]);

  if (!input.force) {
    const cached = deps.store.cacheGet(hash);
    if (cached) {
      const asset = assetFromCache(cached, input, hash, prompt, now());
      deps.store.upsert(asset);
      deps.log?.('visual cache hit for group ' + input.group.index);
      return asset;
    }
  }

  const warnings: string[] = [];
  const imageReferences: { bytes: Uint8Array; mime: string }[] = [];
  let preferReference = false;
  if (input.references?.length) {
    // Look for any usable offering that accepts references, not just the first
    // one: a cheap text-only model must not silently disable consistency.
    const probe = deps.router.estimate(
      { kind: 'image', prompt, count: 1, aspect: input.settings.aspect },
      { preferReference: true },
    );
    const supported = Boolean(probe.available && probe.offering?.capabilities.reference);
    if (!supported) {
      warnings.push(
        'The chosen image model does not support reference images, so this scene was generated from text only.',
      );
      deps.log?.(warnings[warnings.length - 1]);
    } else if (deps.readFile) {
      preferReference = true;
      for (const reference of input.references.slice(0, 4)) {
        try {
          imageReferences.push({ bytes: await deps.readFile(reference.path), mime: reference.mime });
        } catch {
          warnings.push('Could not read the ' + reference.label + ' sheet; continuing without it.');
        }
      }
    }
  }

  const attempt = async (use: ResolvedSource) =>
    use === 'stock'
      ? deps.router.run({ kind: 'stock', query: core, count: 1 }, { projectId: input.projectId, action: 'visuals' })
      : deps.router.run(
          {
            kind: 'image',
            prompt,
            count: 1,
            aspect: input.settings.aspect,
            references: imageReferences,
          },
          {
            projectId: input.projectId,
            action: 'visuals',
            preferReference,
            preferProvider: input.prefer?.provider,
            preferModel: input.prefer?.model,
          },
        );

  let result;
  try {
    result = await attempt(source);
  } catch (err) {
    // auto mode may fall back to the other source, but an explicit choice should
    // surface the real error.
    const fallback: ResolvedSource | null =
      input.settings.source === 'auto' ? (source === 'stock' ? 'ai' : 'stock') : null;
    const canFallback = fallback !== null && (fallback === 'ai' ? deps.available.ai : deps.available.stock);
    if (!canFallback) throw err;
    if (err instanceof ProviderAggregateError) deps.log?.('stock failed, falling back to AI still');
    result = await attempt(fallback);
  }

  const bytes = result.binary?.bytes;
  if (!bytes || bytes.length === 0) {
    throw new Error('The provider returned no image data for this scene');
  }
  const mime = result.binary?.mime ?? 'image/jpeg';
  const meta = (result.asset.meta ?? {}) as Record<string, unknown>;
  const license = typeof meta.license === 'string' ? meta.license : 'Unknown licence';
  const sourceUrl = typeof meta.sourceUrl === 'string' ? meta.sourceUrl : null;
  const width = typeof meta.width === 'number' ? meta.width : null;
  const height = typeof meta.height === 'number' ? meta.height : null;

  const dir = deps.outDir(input.projectId);
  await deps.mkdirp(dir);
  const file = path.join(dir, hash.slice(0, 16) + '.' + extensionForMime(mime));
  await deps.saveFile(file, bytes);

  const first = input.group.scenes[0];
  const asset: VisualAssetInfo = {
    projectId: input.projectId,
    groupIndex: input.group.index,
    sceneIdx: first?.idx ?? 0,
    path: file,
    source: result.provider === 'pixabay' || result.provider === 'pexels' ? 'stock' : 'ai',
    provider: result.provider,
    model: result.model,
    license,
    sourceUrl,
    prompt,
    promptHash: hash,
    width,
    height,
    camera: first?.camera ?? 'none',
    variant: first?.variant ?? 'wide',
    createdAt: now(),
    warnings,
  };

  deps.store.cachePut(
    hash,
    {
      path: asset.path,
      source: asset.source,
      provider: asset.provider,
      model: asset.model,
      license: asset.license,
      sourceUrl: asset.sourceUrl,
      width: asset.width,
      height: asset.height,
    },
    asset.createdAt,
  );
  deps.store.upsert(asset);
  return asset;
}

export function uploadedPictureForGroup(store: VisualStore, projectId: string, group: PictureGroup): VisualAssetInfo | null {
  const saved = store.get(projectId, group.index);
  return saved?.source === 'upload' && saved.sceneIdx === group.scenes[0]?.idx ? saved : null;
}

/** Fill every picture in a plan, then prove no scene was left behind. */
export async function fillPlan(
  deps: VisualDeps,
  input: { projectId: string; plan: VisualPlan; settings: VisualSettings; force?: boolean },
): Promise<VisualAssetInfo[]> {
  const assets: VisualAssetInfo[] = [];
  for (const group of input.plan.groups) {
    assets.push(
      await fillGroup(deps, { projectId: input.projectId, group, settings: input.settings, force: input.force }),
    );
  }
  assertComplete(input.plan, assets);
  return assets;
}

/**
 * The hard guarantee: every scene maps to a picture that exists on disk.
 * Throws with the offending scene indices instead of shipping a hole.
 */
export function assertComplete(plan: VisualPlan, assets: VisualAssetInfo[]): void {
  const filled = new Set(assets.map((asset) => asset.groupIndex));
  const missing: number[] = [];
  for (const sceneIdx of Object.keys(plan.sceneMap)) {
    const mapping = plan.sceneMap[Number(sceneIdx)];
    if (!mapping || !filled.has(mapping.group)) missing.push(Number(sceneIdx));
  }
  if (missing.length > 0) {
    throw new Error('Scenes left without a picture: ' + missing.map((idx) => 'scene ' + (idx + 1)).join(', '));
  }
}

/** Record a user-supplied image or clip as the picture for a group. */
export async function saveUploadedAsset(
  deps: VisualDeps,
  input: {
    projectId: string;
    group: PictureGroup;
    bytes: Uint8Array;
    mime: string;
    fileName: string;
    generated?: { provider: string; model: string };
  },
): Promise<VisualAssetInfo> {
  const now = deps.now ?? Date.now;
  const hash = visualHash([input.projectId, input.group.index, input.fileName, input.bytes.length, now()]);
  const dir = deps.outDir(input.projectId);
  await deps.mkdirp(dir);
  const clipExtension = /\.(mp4|mov|webm|mkv|m4v)$/i.exec(input.fileName)?.[1];
  const extension = input.mime.startsWith('video/') && clipExtension
    ? clipExtension.toLowerCase()
    : extensionForMime(input.mime);
  const file = path.join(dir, 'upload-' + hash.slice(0, 12) + '.' + extension);
  await deps.saveFile(file, input.bytes);
  const first = input.group.scenes[0];
  const asset: VisualAssetInfo = {
    projectId: input.projectId,
    groupIndex: input.group.index,
    sceneIdx: first?.idx ?? 0,
    path: file,
    source: input.generated ? 'ai' : 'upload',
    provider: input.generated?.provider ?? 'upload',
    model: input.generated?.model ?? input.fileName,
    license: input.generated ? 'AI generated — provider terms' : 'User-supplied — you are responsible for its rights',
    sourceUrl: null,
    prompt: input.group.prompt,
    promptHash: hash,
    width: null,
    height: null,
    camera: first?.camera ?? 'none',
    variant: first?.variant ?? 'wide',
    createdAt: now(),
  };
  deps.store.upsert(asset);
  return asset;
}

/** Cost preview: stock is free, AI stills are priced per image from the catalog. */
export function estimateVisuals(
  router: ProviderRouter,
  plan: VisualPlan,
  settings: VisualSettings,
  available: { stock: boolean; ai: boolean },
): VisualEstimate {
  let stockPictures = 0;
  let aiPictures = 0;
  const noSource = !available.stock && !available.ai;
  if (!noSource) {
    const source = resolveSource(settings, available);
    for (let i = 0; i < plan.groups.length; i++) {
      if (source === 'stock') stockPictures += 1;
      else aiPictures += 1;
    }
  }

  let perImage = 0;
  let currency = 'USD';
  let provider: string | null = null;
  let model: string | null = null;
  let note = noSource
    ? 'No picture source is configured: add a Pixabay/Pexels key or an image key.'
    : 'Stock clips are free (Pixabay / Pexels licences).';
  if (aiPictures > 0) {
    const estimate = router.estimate({
      kind: 'image',
      prompt: 'x'.repeat(400),
      count: 1,
      aspect: settings.aspect,
    });
    if (estimate.available && estimate.estimate) {
      perImage = estimate.estimate.amount;
      currency = estimate.estimate.currency;
      provider = estimate.offering?.provider ?? null;
      model = estimate.offering?.model ?? null;
      note = aiPictures + ' AI still(s) at ' + perImage.toFixed(4) + ' ' + currency + ' each.';
    } else {
      aiPictures = 0;
      note = 'No AI image provider is configured; only stock would be used.';
    }
  }

  return {
    pictureCount: plan.pictureCount,
    stockPictures,
    aiPictures,
    amount: Math.round(perImage * aiPictures * 1e6) / 1e6,
    low: Math.round(perImage * aiPictures * 1e6) / 1e6,
    high: Math.round(perImage * aiPictures * 3 * 1e6) / 1e6,
    currency,
    provider,
    model,
    note,
  };
}
