import fs from 'node:fs';
import path from 'node:path';
import {
  assertMinimumVersion,
  assertSafeUpdate,
  isUpgrade,
  ReleaseRejectedError,
} from '../security/release-policy';
import { verifyReleaseSignature } from './signing';

export interface SignedUpdateManifest {
  version: string;
  minAppVersion: string;
  url: string;
  sha256: string;
  issuedAt: string;
  releaseNotes?: string;
  signature: string;
}

export interface UpdateEvaluation {
  status: 'up-to-date' | 'update-available' | 'minimum-version-blocked' | 'rejected';
  currentVersion: string;
  latestVersion: string;
  minAppVersion: string;
  updateRequired: boolean;
  reason?: string;
  manifest?: SignedUpdateManifest;
}

export interface RollbackState {
  currentVersion: string;
  previousVersion: string | null;
  previousInstallerPath: string | null;
  pendingVerification: boolean;
  bootFailures: number;
  rolledBackFrom: string | null;
  updatedAt: number;
}

const MAX_BOOT_FAILURES_BEFORE_ROLLBACK = 2;

export function evaluateUpdateManifest(opts: {
  manifest: SignedUpdateManifest;
  currentVersion: string;
  pinnedOrigin: string;
  publicKeyPem: string;
}): UpdateEvaluation {
  const { manifest, currentVersion, pinnedOrigin, publicKeyPem } = opts;
  const sigOk = verifyReleaseSignature(
    manifest as unknown as Record<string, unknown>,
    manifest.signature,
    publicKeyPem,
  );
  if (!sigOk) {
    return {
      status: 'rejected',
      currentVersion,
      latestVersion: manifest.version,
      minAppVersion: manifest.minAppVersion,
      updateRequired: false,
      reason: 'Update manifest signature verification failed.',
    };
  }

  let minimumBlocked = false;
  try {
    assertMinimumVersion(currentVersion, manifest.minAppVersion);
  } catch (err) {
    if (err instanceof ReleaseRejectedError) {
      minimumBlocked = true;
    } else {
      throw err;
    }
  }

  if (!isUpgrade(currentVersion, manifest.version)) {
    return {
      status: minimumBlocked ? 'minimum-version-blocked' : 'up-to-date',
      currentVersion,
      latestVersion: manifest.version,
      minAppVersion: manifest.minAppVersion,
      updateRequired: minimumBlocked,
      reason: minimumBlocked ? `Current version ${currentVersion} is below minimum ${manifest.minAppVersion}.` : undefined,
    };
  }

  try {
    assertSafeUpdate({
      url: manifest.url,
      pinnedOrigin,
      currentVersion,
      nextVersion: manifest.version,
      sha256: manifest.sha256,
      expectedSha256: manifest.sha256,
    });
  } catch (err) {
    return {
      status: 'rejected',
      currentVersion,
      latestVersion: manifest.version,
      minAppVersion: manifest.minAppVersion,
      updateRequired: minimumBlocked,
      reason: err instanceof Error ? err.message : String(err),
    };
  }

  return {
    status: minimumBlocked ? 'minimum-version-blocked' : 'update-available',
    currentVersion,
    latestVersion: manifest.version,
    minAppVersion: manifest.minAppVersion,
    updateRequired: minimumBlocked,
    manifest,
  };
}

export function readRollbackState(statePath: string, currentVersion: string): RollbackState {
  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<RollbackState>;
      return {
        currentVersion: parsed.currentVersion ?? currentVersion,
        previousVersion: parsed.previousVersion ?? null,
        previousInstallerPath: parsed.previousInstallerPath ?? null,
        pendingVerification: Boolean(parsed.pendingVerification),
        bootFailures: Number(parsed.bootFailures ?? 0),
        rolledBackFrom: parsed.rolledBackFrom ?? null,
        updatedAt: Number(parsed.updatedAt ?? Date.now()),
      };
    }
  } catch {
    /* corrupt state falls back to clean default */
  }
  return {
    currentVersion,
    previousVersion: null,
    previousInstallerPath: null,
    pendingVerification: false,
    bootFailures: 0,
    rolledBackFrom: null,
    updatedAt: Date.now(),
  };
}

function writeRollbackState(statePath: string, state: RollbackState): RollbackState {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
  return state;
}

export function recordPendingUpdate(
  statePath: string,
  currentVersion: string,
  nextVersion: string,
  previousInstallerPath: string | null = null,
): RollbackState {
  return writeRollbackState(statePath, {
    currentVersion: nextVersion,
    previousVersion: currentVersion,
    previousInstallerPath,
    pendingVerification: true,
    bootFailures: 0,
    rolledBackFrom: null,
    updatedAt: Date.now(),
  });
}

export function markBootHealthy(statePath: string, currentVersion: string): RollbackState {
  const cur = readRollbackState(statePath, currentVersion);
  return writeRollbackState(statePath, {
    ...cur,
    currentVersion,
    pendingVerification: false,
    bootFailures: 0,
    updatedAt: Date.now(),
  });
}

export function recordBootFailure(
  statePath: string,
  currentVersion: string,
): { state: RollbackState; shouldRollback: boolean } {
  const cur = readRollbackState(statePath, currentVersion);
  const nextFailures = cur.bootFailures + 1;
  const shouldRollback = cur.pendingVerification && Boolean(cur.previousVersion) && nextFailures >= MAX_BOOT_FAILURES_BEFORE_ROLLBACK;
  const next = writeRollbackState(statePath, {
    ...cur,
    bootFailures: nextFailures,
    updatedAt: Date.now(),
  });
  return { state: next, shouldRollback };
}

export function executeRollback(statePath: string, currentVersion: string): RollbackState {
  const cur = readRollbackState(statePath, currentVersion);
  const target = cur.previousVersion ?? currentVersion;
  return writeRollbackState(statePath, {
    currentVersion: target,
    previousVersion: null,
    previousInstallerPath: cur.previousInstallerPath,
    pendingVerification: false,
    bootFailures: 0,
    rolledBackFrom: cur.currentVersion,
    updatedAt: Date.now(),
  });
}
