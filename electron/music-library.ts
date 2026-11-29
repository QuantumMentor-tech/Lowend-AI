// Filesystem wiring for the royalty-free music library. The pure loader lives in
// src/core/music/library.ts; this file only supplies real file access, so the
// same loader runs in tests against a fake folder.
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { audioDurationSec } from '../src/core/audio';
import type { MusicLibraryDeps } from '../src/core/music/library';

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac']);

async function listAudio(folder: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    let entries: { name: string; isDirectory(): boolean; isFile(): boolean }[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), relative);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      out.push(relative);
    }
  };
  await walk(folder, '');
  return out;
}

export interface MusicLibraryRoots {
  /** Bundled resources folder (ships with the app). */
  resources: string;
  /** User data folder, so a user can drop their own files in. */
  userData: string;
}

/** Folder searched for `music/` and `sfx/`, most specific first. */
export function musicRoots(paths: MusicLibraryRoots): string[] {
  return [path.join(paths.userData, 'audio'), path.join(paths.resources, 'audio')];
}

export function musicLibraryDeps(roots: string[]): MusicLibraryDeps {
  return {
    roots,
    async readManifest(root) {
      const file = path.join(root, 'library.json');
      try {
        return JSON.parse(await fsp.readFile(file, 'utf8')) as unknown;
      } catch {
        return null;
      }
    },
    listFiles: (folder) => listAudio(folder),
    async readHead(file) {
      let handle: fsp.FileHandle | null = null;
      try {
        handle = await fsp.open(file, 'r');
        const buffer = Buffer.alloc(64 * 1024);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } catch {
        return null;
      } finally {
        await handle?.close().catch(() => undefined);
      }
    },
    async readSidecar(file) {
      try {
        return JSON.parse(await fsp.readFile(file + '.license.json', 'utf8')) as unknown;
      } catch {
        return null;
      }
    },
    probeDuration: (head) => audioDurationSec(head),
    async exists(file) {
      try {
        await fsp.access(file);
        return true;
      } catch {
        return false;
      }
    },
  };
}
