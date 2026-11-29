// Character Studio + Places: prompt building, asset generation with optional
// reference images, and per-asset provenance.
import { createHash } from 'node:crypto';
import path from 'node:path';
import type {
  EntityAsset,
  EntityBundle,
  EntityProfile,
  EntityScope,
  EntityType,
  SceneReference,
} from '../../shared/characters';
import { FACE_VARIANTS, PLACE_ANGLES, PORTRAIT_CANDIDATES, VIEW_VARIANTS } from '../../shared/characters';
import type { ProviderRouter } from '../providers/router';
import { ProviderError } from '../providers/errors';
import type { ImageReference } from '../providers/types';
import type { EntityStore } from './store';

export interface CharacterDeps {
  store: EntityStore;
  router: ProviderRouter;
  outDir(projectId: string): string;
  saveFile(file: string, bytes: Uint8Array): Promise<void>;
  mkdirp(dir: string): Promise<void>;
  readFile(file: string): Promise<Uint8Array>;
  /** Evaluated per call, so adding a key makes the studio usable immediately. */
  isImageReady(): boolean;
  now?: () => number;
  log?(message: string): void;
}

export interface GeneratedAsset {
  asset: EntityAsset;
  warnings: string[];
}

function hash(parts: (string | number)[]): string {
  const h = createHash('sha256');
  for (const part of parts) {
    h.update(String(part));
    h.update('\u0000');
  }
  return h.digest('hex').slice(0, 16);
}

function extensionForMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  return 'jpg';
}

function inferPlaceKind(description: string): EntityProfile['placeKind'] {
  const text = description.toLowerCase();
  const indoor = /\b(indoor|indoors|inside|room|kitchen|hall|office|cabin|bedroom|studio|interior)\b/.test(text);
  const outdoor =
    /\b(outdoor|outdoors|outside|street|forest|beach|field|mountain|harbor|harbour|cliff|garden|sky)\b/.test(text);
  if (indoor && !outdoor) return 'indoor';
  if (outdoor && !indoor) return 'outdoor';
  return 'mixed';
}

const CONSISTENCY = 'Same character, same face, same hair, same clothes and colours as the reference sheet.';

export function portraitPrompt(profile: EntityProfile, candidate: number): string {
  return [
    'Character portrait, head and shoulders, ' +
      (candidate % 2 === 0 ? 'soft studio light' : 'natural window light') +
      '.',
    profile.name + ': ' + profile.description,
    'Neutral background, sharp focus, no text, no watermark.',
    'Variation ' + candidate + ' of ' + PORTRAIT_CANDIDATES + ' (different framing, same person).',
  ].join(' ');
}

export function facePrompt(profile: EntityProfile, variant: string): string {
  return [
    'Character reference sheet, face only, ' + variant + ' expression.',
    profile.name + ': ' + profile.description,
    CONSISTENCY,
    'Plain light-grey background, front-facing, no text.',
  ].join(' ');
}

export function viewPrompt(profile: EntityProfile, variant: string): string {
  return [
    'Character reference sheet, full body, ' + variant + ' view.',
    profile.name + ': ' + profile.description,
    CONSISTENCY,
    'Neutral pose, plain light-grey background, full body visible, no text.',
  ].join(' ');
}

export function placePrompt(profile: EntityProfile, angle: string): string {
  const kind = profile.placeKind ?? 'mixed';
  return [
    'Location reference sheet, ' + kind + ' scene, ' + angle + ' angle.',
    profile.name + ': ' + profile.description,
    'Same location and lighting across angles, no people, no text, no watermark.',
  ].join(' ');
}

export class CharacterService {
  private readonly deps: CharacterDeps;
  private readonly now: () => number;

  constructor(deps: CharacterDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /** Keep profiles in sync with the parsed script without touching assets. */
  syncFromScript(
    projectId: string,
    cast: { name: string; description: string }[],
    places: { name: string; description: string }[],
  ): void {
    const now = this.now();
    for (const entity of cast) {
      this.deps.store.upsertProfile({
        projectId,
        type: 'character',
        name: entity.name,
        description: entity.description,
        now,
      });
    }
    for (const entity of places) {
      this.deps.store.upsertProfile({
        projectId,
        type: 'place',
        name: entity.name,
        description: entity.description,
        placeKind: inferPlaceKind(entity.description),
        now,
      });
    }
  }

  findProfile(entityId: string): EntityProfile | null {
    return this.deps.store.getProfile(entityId);
  }

  listBundles(projectId: string, type: EntityType): EntityBundle[] {
    return this.deps.store.listProfiles(projectId, type).map((profile) => ({
      profile,
      assets: this.deps.store.listAssets(profile.id),
    }));
  }

  /** Does any usable image model accept references? */
  referenceSupport(): boolean {
    const estimate = this.deps.router.estimate(
      { kind: 'image', prompt: 'reference check', count: 1 },
      { preferReference: true },
    );
    return Boolean(estimate.available && estimate.offering?.capabilities.reference);
  }

  private async loadReferences(
    references: SceneReference[] | undefined,
    warnings: string[],
  ): Promise<ImageReference[]> {
    if (!references || references.length === 0) return [];
    if (!this.referenceSupport()) {
      warnings.push(
        'The selected image model has no reference-image support, so these pictures are text-only. Choose a model with the reference capability in the catalog.',
      );
      return [];
    }
    const out: ImageReference[] = [];
    for (const reference of references.slice(0, 4)) {
      try {
        out.push({ bytes: await this.deps.readFile(reference.path), mime: reference.mime });
      } catch {
        warnings.push('Could not read ' + path.basename(reference.path) + ' as a reference; continuing without it.');
      }
    }
    return out;
  }

  private async generate(
    profile: EntityProfile,
    spec: {
      kind: string;
      variant: string;
      prompt: string;
      aspect: '1:1' | '16:9' | '9:16';
      references?: SceneReference[];
    },
  ): Promise<GeneratedAsset> {
    if (!this.deps.isImageReady()) {
      throw new ProviderError({
        code: 'config',
        provider: 'image',
        message: 'No image provider is configured. Add an image key in Settings -> API keys.',
        retryable: false,
      });
    }
    const warnings: string[] = [];
    const references = await this.loadReferences(spec.references, warnings);
    const result = await this.deps.router.run(
      { kind: 'image', prompt: spec.prompt, count: 1, aspect: spec.aspect, references },
      { projectId: profile.projectId, action: 'character', preferReference: references.length > 0 },
    );
    if (!result.binary?.bytes?.length) {
      throw new Error('The image provider returned no picture');
    }

    const dir = this.deps.outDir(profile.projectId);
    await this.deps.mkdirp(dir);
    const file = path.join(
      dir,
      profile.type +
        '-' +
        hash([profile.id, spec.kind, spec.variant, spec.prompt]) +
        '.' +
        extensionForMime(result.binary.mime),
    );
    await this.deps.saveFile(file, result.binary.bytes);

    const asset: EntityAsset = {
      id: globalThis.crypto.randomUUID(),
      entityId: profile.id,
      projectId: profile.projectId,
      type: profile.type,
      scope: profile.scope,
      kind: spec.kind,
      variant: spec.variant,
      path: file,
      provider: result.provider,
      model: result.model,
      prompt: spec.prompt,
      width: null,
      height: null,
      createdAt: this.now(),
    };
    this.deps.store.putAsset(asset);
    return { asset, warnings };
  }

  async generatePortrait(profile: EntityProfile, candidate: number): Promise<GeneratedAsset> {
    // An uploaded photo is the strongest identity reference for candidate portraits.
    const references: SceneReference[] = profile.photoPath
      ? [{ path: profile.photoPath, mime: 'image/png', label: 'photo' }]
      : [];
    return this.generate(profile, {
      kind: 'portrait',
      variant: 'candidate-' + candidate,
      prompt: portraitPrompt(profile, candidate),
      aspect: '1:1',
      references,
    });
  }

  /** The user's pick: portraits are candidates, the first one is the identity reference. */
  chosenPortrait(profileId: string): EntityAsset | null {
    return this.deps.store.listAssets(profileId).find((asset) => asset.kind === 'portrait') ?? null;
  }

  async generateFace(profile: EntityProfile, variant: string): Promise<GeneratedAsset> {
    const references: SceneReference[] = [];
    const chosen = this.chosenPortrait(profile.id);
    if (chosen) references.push({ path: chosen.path, mime: 'image/png', label: profile.name });
    if (profile.photoPath) references.push({ path: profile.photoPath, mime: 'image/png', label: 'photo' });
    return this.generate(profile, {
      kind: 'face',
      variant,
      prompt: facePrompt(profile, variant),
      aspect: '1:1',
      references,
    });
  }

  async generateView(profile: EntityProfile, variant: string): Promise<GeneratedAsset> {
    const chosen = this.chosenPortrait(profile.id);
    const references: SceneReference[] = chosen ? [{ path: chosen.path, mime: 'image/png', label: profile.name }] : [];
    return this.generate(profile, {
      kind: 'view',
      variant,
      prompt: viewPrompt(profile, variant),
      aspect: '9:16',
      references,
    });
  }

  async generatePlaceAngle(profile: EntityProfile, variant: string): Promise<GeneratedAsset> {
    const existing = this.deps.store.listAssets(profile.id).filter((asset) => asset.kind === 'place-sheet');
    const references = existing.slice(0, 1).map((asset) => ({
      path: asset.path,
      mime: 'image/png',
      label: profile.name,
    }));
    return this.generate(profile, {
      kind: 'place-sheet',
      variant,
      prompt: placePrompt(profile, variant),
      aspect: '16:9',
      references,
    });
  }

  /** Regenerate exactly one asset, keeping every other asset's provider/model. */
  async regenerate(assetId: string): Promise<GeneratedAsset> {
    const asset = this.deps.store.getAsset(assetId);
    if (!asset) throw new Error('That picture no longer exists');
    const profile = this.deps.store.getProfile(asset.entityId);
    if (!profile) throw new Error('That character no longer exists');
    return this.generate(profile, {
      kind: asset.kind,
      variant: asset.variant,
      prompt: asset.prompt,
      aspect: asset.kind === 'view' ? '9:16' : asset.kind === 'place-sheet' ? '16:9' : '1:1',
      // Regenerating must not lose consistency: rebuild the same references the
      // original generation used, so the new picture stays on-model.
      references: this.referencesForAsset(asset, profile),
    });
  }

  /** The reference images the original generation used, for the same asset kind. */
  referencesForAsset(asset: EntityAsset, profile: EntityProfile): SceneReference[] {
    const photo: SceneReference[] = profile.photoPath
      ? [{ path: profile.photoPath, mime: 'image/png', label: 'photo' }]
      : [];
    if (asset.kind === 'portrait') return photo;

    const chosen = this.chosenPortrait(asset.entityId);
    const chosenRef: SceneReference[] = chosen ? [{ path: chosen.path, mime: 'image/png', label: profile.name }] : [];

    if (asset.kind === 'face' || asset.kind === 'view') return [...chosenRef, ...photo];

    if (asset.kind === 'place-sheet') {
      const other = this.deps.store
        .listAssets(profile.id)
        .find((candidate) => candidate.kind === 'place-sheet' && candidate.variant !== asset.variant);
      if (other) return [{ path: other.path, mime: 'image/png', label: profile.name }];
      return photo;
    }
    return [];
  }

  promote(profileId: string, scope: EntityScope, seasonId: string | null): EntityProfile {
    const promoted = this.deps.store.promote(profileId, scope, seasonId, this.now());
    if (!promoted) throw new Error('That character no longer exists');
    return promoted;
  }

  /** Sheets to send as references for a scene, by entity name. */
  referencesForScene(projectId: string, characterNames: string[], placeName: string | null): SceneReference[] {
    const references: SceneReference[] = [];
    const pickSheet = (profile: EntityProfile): EntityAsset | null => {
      const assets = this.deps.store.listAssets(profile.id);
      const face = assets.find((asset) => asset.kind === 'face' && asset.variant === 'neutral');
      const view = assets.find((asset) => asset.kind === 'view' && asset.variant === 'front');
      const portrait = assets.find((asset) => asset.kind === 'portrait');
      return face ?? view ?? portrait ?? null;
    };

    for (const name of characterNames.slice(0, 3)) {
      const profile = this.deps.store.findByName(projectId, 'character', name);
      if (!profile) continue;
      const sheet = pickSheet(profile);
      if (sheet) references.push({ path: sheet.path, mime: 'image/png', label: profile.name });
    }
    if (placeName) {
      const profile = this.deps.store.findByName(projectId, 'place', placeName);
      const sheet = profile
        ? this.deps.store.listAssets(profile.id).find((asset) => asset.kind === 'place-sheet')
        : null;
      if (sheet) references.push({ path: sheet.path, mime: 'image/png', label: placeName });
    }
    return references;
  }

  setPhoto(profileId: string, photoPath: string | null): void {
    this.deps.store.setPhoto(profileId, photoPath, this.now());
  }

  /** Variants a job must generate, in order. */
  variantsFor(action: 'portraits' | 'sheet' | 'place-sheet'): string[] {
    if (action === 'portraits') {
      return Array.from({ length: PORTRAIT_CANDIDATES }, (_, i) => 'candidate-' + (i + 1));
    }
    if (action === 'sheet') return [...FACE_VARIANTS, ...VIEW_VARIANTS];
    return [...PLACE_ANGLES];
  }
}
