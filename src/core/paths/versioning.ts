import fs from 'node:fs';
import path from 'node:path';

/** Remove cache folders named for old app versions; keeps the current version. */
export function cleanupVersionedCache(cacheDir: string, currentVersion: string): string[] {
  if (!fs.existsSync(cacheDir)) return [];
  const removed: string[] = [];
  for (const entry of fs.readdirSync(cacheDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!/^v\d+\.\d+\.\d+$/.test(entry.name)) continue;
    if (entry.name === `v${currentVersion}`) continue;
    try {
      fs.rmSync(path.join(cacheDir, entry.name), { recursive: true, force: true });
      removed.push(entry.name);
    } catch {
      /* in-use folders are retried next launch */
    }
  }
  return removed;
}
