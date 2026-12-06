import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanupVersionedCache } from '../../src/core/paths/versioning';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('versioned cache cleanup', () => {
  it('keeps the current version and normal caches, removes old version folders', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-cache-'));
    dirs.push(root);
    for (const name of ['v0.1.0', 'v0.2.0', 'v0.3.0', 'thumbs', 'job-object']) {
      fs.mkdirSync(path.join(root, name));
    }
    expect(cleanupVersionedCache(root, '0.3.0').sort()).toEqual(['v0.1.0', 'v0.2.0']);
    expect(fs.existsSync(path.join(root, 'v0.3.0'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'thumbs'))).toBe(true);
  });
});
