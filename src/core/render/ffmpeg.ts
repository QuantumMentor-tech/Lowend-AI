// Finds the FFmpeg binary and probes what this machine can encode.
// Resolution order: explicit path (env/settings) -> bundled resources ->
// repo resources -> PATH. A missing binary produces an actionable error.
import path from 'node:path';
import { parseEncoders, pickEncoder, type EncoderChoice } from './encoders';

export type FfmpegSource = 'explicit' | 'bundled' | 'repo' | 'path';

export interface ResolvedFfmpeg {
  path: string;
  source: FfmpegSource;
}

export interface FfmpegResolveOptions {
  /** Explicit path from settings or the LOWEND_FFMPEG env var (or a getter, so it can arrive later). */
  explicitPath?: string | null | (() => string | null | undefined);
  /** Packaged app resources folder (process.resourcesPath). */
  resourcesPath?: string | null;
  /** Repository root, used for a checked-in resources/ffmpeg folder. */
  repoRoot?: string | null;
  pathEnv?: string | null;
  platform?: NodeJS.Platform;
  exists(file: string): Promise<boolean>;
}

export class FfmpegUnavailableError extends Error {
  readonly tried: string[];
  constructor(tried: string[]) {
    super(
      'FFmpeg was not found, so the video cannot be built. Fix it in one of these ways:\n' +
        '  - download a static build from https://ffmpeg.org/download.html and set LOWEND_FFMPEG to the ffmpeg executable\n' +
        '  - or place ffmpeg next to the app in resources/ffmpeg/\n' +
        '  - or install FFmpeg so that "ffmpeg" works in a terminal (PATH)\n' +
        'Looked in: ' +
        (tried.length > 0 ? tried.join(', ') : 'nothing (no candidates)'),
    );
    this.name = 'FfmpegUnavailableError';
    this.tried = tried;
  }
}

function binaryNames(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg'];
}

function pathEntries(pathEnv: string, platform: NodeJS.Platform): string[] {
  const separator = platform === 'win32' ? ';' : ':';
  return pathEnv
    .split(separator)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

/** Locate an FFmpeg executable. Throws FfmpegUnavailableError when nothing is found. */
export async function resolveFfmpeg(options: FfmpegResolveOptions): Promise<ResolvedFfmpeg> {
  const platform = options.platform ?? process.platform;
  const names = binaryNames(platform);
  const tried: string[] = [];

  const findIn = async (dir: string, source: FfmpegSource): Promise<ResolvedFfmpeg | null> => {
    for (const name of names) {
      const candidate = path.join(dir, name);
      tried.push(candidate);
      if (await options.exists(candidate)) return { path: candidate, source };
    }
    return null;
  };

  const explicitRaw = typeof options.explicitPath === 'function' ? options.explicitPath() : options.explicitPath;
  const explicit = explicitRaw?.trim();
  if (explicit) {
    tried.push(explicit);
    if (await options.exists(explicit)) return { path: explicit, source: 'explicit' };
    // An explicit path that does not exist is a user error worth reporting
    // immediately rather than silently falling back to PATH.
    throw new FfmpegUnavailableError(tried);
  }

  if (options.resourcesPath) {
    const bundled = await findIn(path.join(options.resourcesPath, 'ffmpeg'), 'bundled');
    if (bundled) return bundled;
  }

  if (options.repoRoot) {
    const repo = await findIn(path.join(options.repoRoot, 'resources', 'ffmpeg'), 'repo');
    if (repo) return repo;
  }

  const pathEnv = options.pathEnv ?? process.env.PATH ?? '';
  for (const dir of pathEntries(pathEnv, platform)) {
    const found = await findIn(dir, 'path');
    if (found) return found;
  }

  throw new FfmpegUnavailableError(tried);
}

export interface FfmpegRunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type FfmpegRun = (file: string, args: string[]) => Promise<FfmpegRunResult>;

export interface FfmpegToolchainInfo extends ResolvedFfmpeg {
  version: string | null;
  encoders: string[];
  encoder: EncoderChoice;
}

export interface FfmpegToolchainDeps extends FfmpegResolveOptions {
  run: FfmpegRun;
}

/** Parse the first line of `ffmpeg -version` into a version string. */
export function parseFfmpegVersion(output: string): string | null {
  const match = /ffmpeg version (\S+)/i.exec(output);
  return match ? match[1] : null;
}

/**
 * Resolve and cache the encoder check. An advertised hardware encoder may
 * still be unusable with the installed driver or without a supported GPU.
 */
export function createFfmpegToolchain(deps: FfmpegToolchainDeps): {
  info(): Promise<FfmpegToolchainInfo>;
  reset(): void;
} {
  let cached: Promise<FfmpegToolchainInfo> | null = null;

  const probe = async (): Promise<FfmpegToolchainInfo> => {
    const resolved = await resolveFfmpeg(deps);
    let version: string | null = null;
    let encoders: string[] = [];
    try {
      const versionRun = await deps.run(resolved.path, ['-hide_banner', '-version']);
      version = parseFfmpegVersion(versionRun.stdout + versionRun.stderr);
      const encoderRun = await deps.run(resolved.path, ['-hide_banner', '-encoders']);
      encoders = parseEncoders(encoderRun.stdout + encoderRun.stderr);
    } catch {
      // A binary that cannot answer -version/-encoders still renders with libx264.
      version = null;
      encoders = [];
    }
    let candidates = encoders;
    let encoder = pickEncoder(candidates);
    while (encoder.hardware) {
      const check = await deps.run(resolved.path, [
        '-hide_banner', '-nostdin', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=size=320x240:rate=25',
        '-frames:v', '1', '-c:v', encoder.name, ...encoder.args, '-f', 'null', '-',
      ]).catch(() => null);
      if (check?.code === 0) break;
      candidates = candidates.filter((name) => name !== encoder.name);
      encoder = pickEncoder(candidates);
    }
    return { ...resolved, version, encoders, encoder };
  };

  return {
    info() {
      cached ??= probe().catch((err: unknown) => {
        cached = null;
        throw err;
      });
      return cached;
    },
    reset() {
      cached = null;
    },
  };
}
