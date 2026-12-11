import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import {
  EVAL_SCRIPTS,
  EvalStore,
  buildContactSheetEntries,
  evaluateScriptSpec,
} from '../../src/core/eval';

describe('Internal Evaluation Suite (10 Scripts, Auto Checks, Contact Sheet & Regressions)', () => {
  it('ships exactly 10 fixed test scripts and runs all 5 automatic checks', () => {
    expect(EVAL_SCRIPTS.length).toBe(10);

    for (const spec of EVAL_SCRIPTS) {
      const res = evaluateScriptSpec(spec);
      expect(res.passed).toBe(true);
      expect(res.checks.validPictures).toBe(true);
      expect(res.checks.captionsAligned).toBe(true);
      expect(res.checks.audioLoudnessInRange).toBe(true);
      expect(res.checks.noBlackFrames).toBe(true);
      expect(res.checks.correctAspectRatio).toBe(true);
    }

    // Verify each automatic check catches violations
    const badRes = evaluateScriptSpec(EVAL_SCRIPTS[0]!, [
      {
        hasValidPicture: false,
        captionDriftMs: 600,
        loudnessLufs: -30,
        blackFrameCount: 3,
        aspectRatio: '9:16',
      },
    ]);
    expect(badRes.passed).toBe(false);
    expect(badRes.checks.validPictures).toBe(false);
    expect(badRes.checks.captionsAligned).toBe(false);
    expect(badRes.checks.audioLoudnessInRange).toBe(false);
    expect(badRes.checks.noBlackFrames).toBe(false);
    expect(badRes.checks.correctAspectRatio).toBe(false);
  });

  it('stores runs per app version, detects regressions, and persists manual contact-sheet reviews', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lowend-eval-'));
    const db = openDatabase(path.join(dir, 'eval.db'));
    migrate(db, MIGRATIONS);
    try {
      const store = new EvalStore(db);

      // Baseline run on v0.2.0 (all 10 pass)
      const v1 = store.runDefaultSuite('0.2.0');
      expect(v1.autoPassed).toBe(10);
      expect(v1.autoTotal).toBe(10);
      expect(v1.regressions).toEqual([]);
      expect(v1.contactSheet.length).toBeGreaterThan(10);

      // Update manual review on first contact sheet entry
      const firstEntry = v1.contactSheet[0]!;
      const reviewed = store.updateReview(v1.id, firstEntry.id, 'pass', 'Consistent face & coat');
      expect(reviewed?.manualPassed).toBe(1);

      // New run on v0.2.1 where script 1 regresses (black frame detected)
      const resultsV2 = EVAL_SCRIPTS.map((spec, idx) =>
        idx === 0
          ? evaluateScriptSpec(spec, [
              {
                hasValidPicture: true,
                captionDriftMs: 50,
                loudnessLufs: -16,
                blackFrameCount: 2,
                aspectRatio: spec.aspect,
              },
            ])
          : evaluateScriptSpec(spec),
      );
      const v2 = store.saveRun('0.2.1', resultsV2, buildContactSheetEntries(EVAL_SCRIPTS));
      expect(v2.autoPassed).toBe(9);
      expect(v2.regressions.length).toBe(1);
      expect(v2.regressions[0]).toContain('eval-01-explainer');
      expect(v2.regressions[0]).toContain('v0.2.0');
    } finally {
      db.close();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        /* best effort */
      }
    }
  });
});
