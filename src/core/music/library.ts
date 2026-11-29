// The royalty-free music/SFX library. A manifest ships with the app; audio
// files live in a music folder (bundled resources or the user-data folder).
// Every track keeps its own licence; a file found without one is only usable
// when the user picks it by hand, never by the automatic mood match.
import type { AudioAssetKind, LicenseInfo, LibraryTrack, MusicLibraryView, MusicMood } from '../../shared/music';
import { MUSIC_MOODS } from '../../shared/music';

export interface LibraryManifestTrack {
  id: string;
  kind: AudioAssetKind;
  title: string;
  /** Path relative to the music root, e.g. "music/calm-drift.mp3". */
  file: string;
  moods?: MusicMood[];
  tags?: string[];
  durationSec?: number;
  license?: Partial<LicenseInfo>;
  sourceUrl?: string;
}

export interface LibraryManifest {
  version: number;
  tracks: LibraryManifestTrack[];
}

export interface MusicLibraryDeps {
  /** Folders that may hold `music/` and `sfx/` subfolders, most specific first. */
  roots: string[];
  /** Reads and parses a manifest; returns null when the file is absent. */
  readManifest(root: string): Promise<unknown>;
  /** Lists files below a folder as paths relative to that folder (forward slashes). */
  listFiles(folder: string): Promise<string[]>;
  /** Reads the first bytes of a file, for a duration probe. */
  readHead?(file: string): Promise<Uint8Array | null>;
  /** Reads a `<file>.license.json` sidecar, if present. */
  readSidecar?(file: string): Promise<unknown>;
  /** Turns audio head bytes into a duration, when possible. */
  probeDuration?(head: Uint8Array): number | null;
  exists(file: string): Promise<boolean>;
}

const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'];

/** How long a cue is assumed to last when the file itself cannot be measured. */
export const DEFAULT_SFX_SEC = 1.5;
export const DEFAULT_MUSIC_SEC = 60;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function moodsOf(value: unknown): MusicMood[] {
  if (!Array.isArray(value)) return [];
  return value.filter((mood): mood is MusicMood => MUSIC_MOODS.includes(mood as MusicMood));
}

function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim())).map((tag) => tag.trim());
}

export function parseLicense(raw: unknown): LicenseInfo | null {
  if (!isObject(raw)) return null;
  const name = str(raw.name).trim();
  const url = str(raw.url).trim();
  if (!name || !url) return null;
  return {
    name,
    url,
    attribution: str(raw.attribution).trim(),
    requiresAttribution: raw.requiresAttribution === true || Boolean(str(raw.attribution).trim()),
  };
}

/** Validate a manifest, dropping entries that could not be used anyway. */
export function parseManifest(raw: unknown): LibraryManifestTrack[] {
  if (!isObject(raw) || !Array.isArray(raw.tracks)) return [];
  const out: LibraryManifestTrack[] = [];
  for (const entry of raw.tracks) {
    if (!isObject(entry)) continue;
    const id = str(entry.id).trim();
    const file = str(entry.file).trim();
    const kind = entry.kind === 'sfx' ? 'sfx' : entry.kind === 'music' ? 'music' : null;
    if (!id || !file || !kind) continue;
    const durationSec = typeof entry.durationSec === 'number' && entry.durationSec > 0 ? entry.durationSec : undefined;
    out.push({
      id,
      kind,
      title: str(entry.title).trim() || id,
      file,
      moods: moodsOf(entry.moods),
      tags: tagsOf(entry.tags),
      durationSec,
      license: parseLicense(entry.license) ?? undefined,
      sourceUrl: str(entry.sourceUrl).trim() || undefined,
    });
  }
  // A duplicate id would make a saved plan ambiguous.
  const seen = new Set<string>();
  return out.filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}

function join(root: string, relative: string): string {
  const folder = root.replace(/[\\/]+$/, '');
  return folder + '/' + relative.replace(/^[\\/]+/, '');
}

function baseName(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return index >= 0 ? file.slice(index + 1) : file;
}

function stem(file: string): string {
  return baseName(file).replace(/\.[^.]+$/, '');
}

function isAudio(file: string): boolean {
  const lower = file.toLowerCase();
  return AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** A file dropped into the folder without a manifest entry. */
async function discoveredTrack(deps: MusicLibraryDeps, root: string, relative: string): Promise<LibraryTrack | null> {
  if (!isAudio(relative)) return null;
  const path = join(root, relative);
  const kind: AudioAssetKind = /(^|\/)sfx\//i.test(relative.replace(/\\/g, '/')) ? 'sfx' : 'music';
  const sidecar = deps.readSidecar ? parseLicense(await deps.readSidecar(path).catch(() => null)) : null;
  let durationSec = kind === 'music' ? DEFAULT_MUSIC_SEC : DEFAULT_SFX_SEC;
  if (deps.readHead && deps.probeDuration) {
    const head = await deps.readHead(path).catch(() => null);
    const measured = head ? deps.probeDuration(head) : null;
    if (measured && measured > 0) durationSec = measured;
  }
  return {
    id: 'local/' + relative.replace(/\\/g, '/').replace(/\.[^.]+$/, ''),
    title: stem(relative),
    kind,
    file: relative,
    path,
    available: true,
    moods: [],
    tags: tagsOf(stem(relative).split(/[\s_-]+/)),
    durationSec,
    license: sidecar,
    sourceUrl: null,
    unverified: sidecar === null,
    generated: false,
  };
}

/**
 * Build the visible library: manifest tracks resolved against the roots, plus
 * any audio file the user dropped in. A track that exists in no root is kept
 * but marked unavailable, so the UI can say what is missing instead of hiding it.
 */
export async function loadLibrary(deps: MusicLibraryDeps): Promise<MusicLibraryView> {
  const tracks: LibraryTrack[] = [];
  const seenFiles = new Set<string>();

  for (const root of deps.roots) {
    const manifest = parseManifest(await deps.readManifest(root).catch(() => null));
    for (const entry of manifest) {
      const relative = entry.file.replace(/\\/g, '/');
      const path = join(root, relative);
      const available = await deps.exists(path).catch(() => false);
      let durationSec = entry.durationSec ?? (entry.kind === 'music' ? DEFAULT_MUSIC_SEC : DEFAULT_SFX_SEC);
      if (available && !entry.durationSec && deps.readHead && deps.probeDuration) {
        const head = await deps.readHead(path).catch(() => null);
        const measured = head ? deps.probeDuration(head) : null;
        if (measured && measured > 0) durationSec = measured;
      }
      const key = entry.id;
      if (tracks.some((track) => track.id === key)) continue;
      tracks.push({
        id: entry.id,
        title: entry.title,
        kind: entry.kind,
        file: relative,
        path: available ? path : null,
        available,
        moods: entry.moods ?? [],
        tags: entry.tags ?? [],
        durationSec,
        license: parseLicense(entry.license),
        sourceUrl: entry.sourceUrl ?? null,
        unverified: false,
        generated: false,
      });
      seenFiles.add(relative);
    }

    // Anything else in the folder is usable, but never auto-selected when its
    // licence is unknown.
    const files = await deps.listFiles(root).catch(() => [] as string[]);
    for (const relative of files) {
      const normalised = relative.replace(/\\/g, '/');
      if (!isAudio(normalised) || seenFiles.has(normalised)) continue;
      if (tracks.some((track) => track.file === normalised)) continue;
      const discovered = await discoveredTrack(deps, root, normalised);
      if (discovered) {
        tracks.push(discovered);
        seenFiles.add(normalised);
      }
    }
  }

  tracks.sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title));
  return { tracks, roots: deps.roots };
}

/** Tracks that may be chosen automatically: present, and licence known. */
export function usableTracks(tracks: LibraryTrack[], kind: AudioAssetKind): LibraryTrack[] {
  return tracks.filter((track) => track.kind === kind && track.available && !track.unverified);
}

/** Deterministic pick for a mood: prefer a mood tag, then any usable track. */
export function pickForMood(tracks: LibraryTrack[], mood: MusicMood, seed: number): LibraryTrack | null {
  const usable = usableTracks(tracks, 'music');
  if (usable.length === 0) return null;
  const tagged = usable.filter((track) => track.moods.includes(mood));
  const pool = tagged.length > 0 ? tagged : usable;
  const index = Math.abs(Math.trunc(seed)) % pool.length;
  return pool[index];
}

/** Find a track for an SFX tag, matching tags before titles. */
export function pickForTag(tracks: LibraryTrack[], tag: string): LibraryTrack | null {
  const needle = tag.trim().toLowerCase();
  if (!needle) return null;
  const usable = usableTracks(tracks, 'sfx');
  const tagHit = usable.find((track) => track.tags.some((value) => value.toLowerCase() === needle));
  if (tagHit) return tagHit;
  const titleHit = usable.find((track) => track.title.toLowerCase().includes(needle));
  return titleHit ?? null;
}
