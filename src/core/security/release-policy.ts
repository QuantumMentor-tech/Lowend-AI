// Guards for any future auto-updater. The app currently ships without an
// updater; these helpers make the release rules testable before one is added.

export interface UpdateRelease {
  /** HTTPS download URL for the signed installer/archive. */
  url: string;
  /** Exact pinned release origin, e.g. https://updates.example.com. */
  pinnedOrigin: string;
  currentVersion: string;
  nextVersion: string;
  /** SHA-256 the downloaded artifact is expected to have. */
  sha256: string;
  expectedSha256: string;
}

export class ReleaseRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReleaseRejectedError';
  }
}

function parseVersion(value: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/i.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isUpgrade(currentVersion: string, nextVersion: string): boolean {
  const current = parseVersion(currentVersion);
  const next = parseVersion(nextVersion);
  if (!current || !next) return false;
  for (let i = 0; i < 3; i += 1) {
    if (next[i] > current[i]) return true;
    if (next[i] < current[i]) return false;
  }
  return false;
}

export function assertMinimumVersion(currentVersion: string, minimumVersion: string): void {
  const current = parseVersion(currentVersion);
  const minimum = parseVersion(minimumVersion);
  if (!current || !minimum) throw new ReleaseRejectedError('Versions must be semantic versions.');
  for (let i = 0; i < 3; i += 1) {
    if (current[i] > minimum[i]) return;
    if (current[i] < minimum[i]) {
      throw new ReleaseRejectedError(`This build is older than the required minimum version ${minimumVersion}.`);
    }
  }
}

export function isSafeUpdateUrl(raw: string, pinnedOrigin: string): boolean {
  try {
    const url = new URL(raw);
    const pinned = new URL(pinnedOrigin);
    if (url.protocol !== 'https:' || pinned.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    return url.origin === pinned.origin;
  } catch {
    return false;
  }
}

/** Throws unless the release is HTTPS, same pinned origin, newer and checksum-identical. */
export function assertSafeUpdate(release: UpdateRelease): void {
  if (!isSafeUpdateUrl(release.url, release.pinnedOrigin)) {
    throw new ReleaseRejectedError('Updates must come from the pinned HTTPS origin.');
  }
  if (!isUpgrade(release.currentVersion, release.nextVersion)) {
    throw new ReleaseRejectedError('Refusing to install a downgrade or the same version.');
  }
  if (!/^[a-f0-9]{64}$/i.test(release.sha256) || release.sha256.toLowerCase() !== release.expectedSha256.toLowerCase()) {
    throw new ReleaseRejectedError('The update artifact failed its SHA-256 check.');
  }
}
