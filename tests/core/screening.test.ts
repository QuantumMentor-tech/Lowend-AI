import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { ScreeningStore, exportScreeningEpisode } from '../../src/core/screening';
import {
  buildTimelineFromEpisode,
  exportTimelineJson,
  importTimelineJson,
} from '../../src/core/editor/contract';

function makeEnv() {
  const dir = mkdtempSync(path.join(tmpdir(), 'lowend-scr-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  return {
    dir,
    db,
    cleanup() {
      db.close();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        /* best effort */
      }
    },
  };
}

describe('Screening Room & Stable Timeline JSON Contract', () => {
  it('manages takes, per-scene regeneration/approval, episode approval, and exports', () => {
    const { dir, db, cleanup } = makeEnv();
    try {
      const store = new ScreeningStore(db);
      const clip1 = path.join(dir, 's1_t1.mp4');
      const clip2 = path.join(dir, 's1_t2.mp4');
      writeFileSync(clip1, Buffer.from([1, 2, 3]));
      writeFileSync(clip2, Buffer.from([4, 5, 6]));

      const ep = store.save({
        projectId: 'p1',
        seasonNumber: 1,
        episodeNumber: 1,
        title: 'Lantern Gate',
        modelId: 'gemini-omni-1.2-flash',
        scenes: [
          {
            sceneIndex: 1,
            title: 'Opening Courtyard',
            prompt: 'Lanterns glow in mist.',
            approved: false,
            activeTakeId: 'take-1',
            takes: [
              {
                takeId: 'take-1',
                takeNumber: 1,
                clipPath: clip1,
                lastFramePath: null,
                provider: 'gemini',
                modelId: 'gemini-omni-1.2-flash',
                durationSec: 5,
                compiledRequest: { prompt: 'Lanterns glow' },
                createdAt: 100,
              },
            ],
          },
        ],
      });

      // Approve scene 1
      const approvedS1 = store.approveScene(ep.id, 1);
      expect(approvedS1.scenes[0]!.approved).toBe(true);

      // Regenerate scene 1 -> adds Take 2 while keeping Take 1 for side-by-side compare
      const regen = store.addTakeAndActivate(ep.id, 1, {
        takeId: 'take-2',
        clipPath: clip2,
        lastFramePath: null,
        provider: 'gemini',
        modelId: 'gemini-omni-1.2-flash',
        durationSec: 5,
        compiledRequest: { prompt: 'Lanterns glow brighter' },
        createdAt: 200,
      });
      expect(regen.take.takeNumber).toBe(2);
      expect(regen.episode.scenes[0]!.takes.length).toBe(2);
      expect(regen.episode.scenes[0]!.activeTakeId).toBe('take-2');

      // Switch back to Take 1 after comparing side by side
      const switched = store.selectTake(ep.id, 1, 'take-1');
      expect(switched.scenes[0]!.activeTakeId).toBe('take-1');

      // Mark episode approved
      const epApproved = store.approveEpisode(ep.id);
      expect(epApproved.approved).toBe(true);
      expect(epApproved.approvedAt).not.toBeNull();

      // Export to timeline_json, fcpxml, edl, mp4
      const outDir = path.join(dir, 'exports');
      const jsonExp = exportScreeningEpisode(epApproved, 'timeline_json', outDir);
      const fcpExp = exportScreeningEpisode(epApproved, 'fcpxml', outDir);
      const mp4Exp = exportScreeningEpisode(epApproved, 'mp4', outDir);
      expect(readFileSync(jsonExp.path, 'utf8')).toContain('lowend-timeline-v1');
      expect(readFileSync(fcpExp.path, 'utf8')).toContain('<fcpxml');
      expect(readFileSync(mp4Exp.path).length).toBe(3);

      // Stable Timeline JSON contract round-trip & validation
      const timeline = buildTimelineFromEpisode(epApproved);
      const serialized = exportTimelineJson(timeline, epApproved.id);
      const imported = importTimelineJson(serialized);
      expect(imported.projectId).toBe('p1');
      expect(imported.clips.length).toBeGreaterThan(0);

      expect(() => importTimelineJson('{"format":"wrong","timeline":{}}')).toThrow();
    } finally {
      cleanup();
    }
  });
});
