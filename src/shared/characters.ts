// Character Studio + Places. Profiles hold the writing (name/description);
// assets are the generated pictures, each with its own provider/model.
export type EntityType = 'character' | 'place';
export type EntityScope = 'project' | 'season' | 'library';

export interface EntityProfile {
  id: string;
  projectId: string;
  type: EntityType;
  name: string;
  description: string;
  scope: EntityScope;
  seasonId: string | null;
  /** Places only. */
  placeKind: 'indoor' | 'outdoor' | 'mixed' | null;
  /** Optional user photo used as the identity reference. */
  photoPath: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface EntityAsset {
  id: string;
  entityId: string;
  projectId: string;
  type: EntityType;
  scope: EntityScope;
  /** portrait | face | view | place-sheet */
  kind: string;
  /** candidate-1..4, neutral/happy/sad/intense, front/side/back, angle-1..3 */
  variant: string;
  path: string;
  provider: string;
  model: string;
  prompt: string;
  width: number | null;
  height: number | null;
  createdAt: number;
  /** Small preview data URL; only populated in snapshots, never stored. */
  thumbDataUrl?: string | null;
}

export interface EntityBundle {
  profile: EntityProfile;
  assets: EntityAsset[];
}

export interface SceneReference {
  path: string;
  mime: string;
  label: string;
}

export interface ContactSheetItem {
  sceneIdx: number;
  path: string;
  source: string;
  provider: string;
  model: string;
  /** Small PNG data URL made by Electron's nativeImage; null when unreadable. */
  thumbDataUrl: string | null;
}

export interface CharacterStudioSnapshot {
  projectId: string;
  characters: EntityBundle[];
  places: EntityBundle[];
  imageReady: boolean;
  referenceReady: boolean;
  contactSheet: ContactSheetItem[];
}

export interface StudioSyncInput {
  projectId: string;
  cast: { name: string; description: string }[];
  places: { name: string; description: string }[];
}

export interface CharactersApi {
  /** Sync profiles from the script, then return everything with previews. */
  snapshot(input: StudioSyncInput): Promise<CharacterStudioSnapshot>;
  generate(input: {
    projectId: string;
    entityId: string;
    action: 'portraits' | 'sheet' | 'place-sheet';
  }): Promise<{ ok: boolean; jobId?: string; error?: string }>;
  regenerate(assetId: string): Promise<AiResultLike<EntityAsset>>;
  pick(entityId: string, assetId: string): Promise<{ ok: boolean }>;
  promote(input: { profileId: string; scope: EntityScope; seasonId?: string | null }): Promise<{
    ok: boolean;
    error?: string;
  }>;
  setPhoto(profileId: string): Promise<AiResultLike<string | null>>;
  openAsset(path: string): Promise<{ ok: boolean }>;
  contactSheet(projectId: string): Promise<ContactSheetItem[]>;
}

/** Mirrors the AiResult envelope without importing shared/types (cycle-free). */
export type AiResultLike<T> = { ok: true; value: T } | { ok: false; error: { code: string; message: string } };

export const FACE_VARIANTS = ['neutral', 'happy', 'sad', 'intense'] as const;
export const VIEW_VARIANTS = ['front', 'side', 'back'] as const;
export const PLACE_ANGLES = ['angle-1', 'angle-2', 'angle-3'] as const;
export const PORTRAIT_CANDIDATES = 4;
