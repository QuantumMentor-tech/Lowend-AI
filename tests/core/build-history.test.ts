import { describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { RenderStore } from '../../src/core/render/store';
import { CostLedger } from '../../src/core/costs/ledger';

function makeDb() {
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return db;
}

describe('build history', () => {
  it('stores the mode, size, spend and failed scenes through the migration', () => {
    const db = makeDb();
    const store = new RenderStore(db);
    store.save({
      id: 'r1',
      projectId: 'p1',
      mp4Path: 'C:/out/p1/final/video.mp4',
      srtPath: 'C:/out/p1/final/captions.srt',
      durationSec: 42,
      encoder: 'libx264',
      preview: false,
      createdAt: 1000,
      mode: 'changed',
      fileSizeBytes: 123456,
      actualUsd: 0.12,
      estimateLowUsd: 0.08,
      estimateHighUsd: 0.24,
      failedScenes: [1, 3],
    });

    const latest = store.latest('p1');
    expect(latest).toMatchObject({
      mode: 'changed',
      fileSizeBytes: 123456,
      actualUsd: 0.12,
      estimateLowUsd: 0.08,
      estimateHighUsd: 0.24,
      failedScenes: [1, 3],
    });
    expect(store.list('p1')).toHaveLength(1);
    db.close();
  });

  it('defaults older-looking rows to full and sums spend since a build started', () => {
    const db = makeDb();
    const ledger = new CostLedger(db);
    ledger.record({
      projectId: 'p1',
      action: 'build-voice',
      kind: 'tts',
      provider: 'elevenlabs',
      model: 'v3',
      estimated: 0.01,
      actual: 0.01,
      currency: 'USD',
      status: 'ok',
      createdAt: 5000,
    });
    ledger.record({
      projectId: 'p1',
      action: 'build-picture',
      kind: 'image',
      provider: 'fal',
      model: 'flux',
      estimated: 0.05,
      actual: 0.05,
      currency: 'USD',
      status: 'failed',
      createdAt: 6000,
    });
    expect(ledger.actualSince('p1', 4000)).toBeCloseTo(0.06, 6);
    expect(ledger.actualSince('p1', 5500)).toBeCloseTo(0.05, 6);

    const store = new RenderStore(db);
    store.save({
      id: 'r2',
      projectId: 'p1',
      mp4Path: 'C:/out/p1/final/video.mp4',
      srtPath: 'C:/out/p1/final/captions.srt',
      durationSec: 10,
      encoder: 'libx264',
      preview: true,
      createdAt: 7000,
    });
    expect(store.latest('p1')?.mode).toBe('preview');
    db.close();
  });
});
