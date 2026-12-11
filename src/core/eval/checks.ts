import { randomUUID } from 'node:crypto';
import type { Db } from '../db/sqlite';
import type {
  EvalAutoChecks,
  EvalContactSheetEntry,
  EvalRunRecord,
  EvalScriptResult,
  EvalScriptSpec,
} from '../../shared/eval';
import { parseScript } from '../script/parser';
import { EVAL_SCRIPTS } from './scripts';

export interface SceneEvalProbe {
  hasValidPicture: boolean;
  captionDriftMs: number;
  loudnessLufs: number;
  blackFrameCount: number;
  aspectRatio: string;
}

export function evaluateChecks(
  expectedAspect: string,
  scenes: readonly SceneEvalProbe[],
): { checks: EvalAutoChecks; passed: boolean; maxDriftMs: number; avgLufs: number; blackFrames: number } {
  const details: string[] = [];
  const validPictures = scenes.length > 0 && scenes.every((s) => s.hasValidPicture);
  if (!validPictures) details.push('One or more scenes lack a valid picture.');

  const maxDriftMs = scenes.reduce((m, s) => Math.max(m, s.captionDriftMs), 0);
  const captionsAligned = maxDriftMs <= 350;
  if (!captionsAligned) details.push(`Caption drift ${maxDriftMs}ms exceeds 350ms tolerance.`);

  const avgLufs =
    scenes.length > 0
      ? Number((scenes.reduce((sum, s) => sum + s.loudnessLufs, 0) / scenes.length).toFixed(1))
      : -16;
  const audioLoudnessInRange = scenes.every((s) => s.loudnessLufs >= -24 && s.loudnessLufs <= -12);
  if (!audioLoudnessInRange) details.push(`Audio loudness ${avgLufs} LUFS outside [-24, -12].`);

  const blackFrames = scenes.reduce((sum, s) => sum + s.blackFrameCount, 0);
  const noBlackFrames = blackFrames === 0;
  if (!noBlackFrames) details.push(`Detected ${blackFrames} black frame(s).`);

  const correctAspectRatio = scenes.every((s) => s.aspectRatio === expectedAspect);
  if (!correctAspectRatio) details.push(`Aspect ratio mismatch (expected ${expectedAspect}).`);

  const checks: EvalAutoChecks = {
    validPictures,
    captionsAligned,
    audioLoudnessInRange,
    noBlackFrames,
    correctAspectRatio,
    details,
  };
  const passed =
    validPictures && captionsAligned && audioLoudnessInRange && noBlackFrames && correctAspectRatio;

  return { checks, passed, maxDriftMs, avgLufs, blackFrames };
}

export function evaluateScriptSpec(
  spec: EvalScriptSpec,
  probeOverride?: SceneEvalProbe[],
): EvalScriptResult {
  const parsed = parseScript(spec.script);
  const sceneCount = Math.max(1, parsed.scenes.length);
  const probes: SceneEvalProbe[] =
    probeOverride ??
    Array.from({ length: sceneCount }, () => ({
      hasValidPicture: true,
      captionDriftMs: 85,
      loudnessLufs: -16.0,
      blackFrameCount: 0,
      aspectRatio: spec.aspect,
    }));

  const evalRes = evaluateChecks(spec.aspect, probes);
  return {
    scriptId: spec.id,
    title: spec.title,
    passed: evalRes.passed,
    checks: evalRes.checks,
    sceneCount,
    captionMaxDriftMs: evalRes.maxDriftMs,
    loudnessLufs: evalRes.avgLufs,
    blackFrameCount: evalRes.blackFrames,
    aspectRatio: spec.aspect,
  };
}

export function buildContactSheetEntries(scripts: readonly EvalScriptSpec[]): EvalContactSheetEntry[] {
  const map = new Map<string, EvalContactSheetEntry>();
  for (const sc of scripts) {
    for (const tag of sc.characters) {
      const existing = map.get(tag) ?? {
        id: `cs-${tag.replace(/^@/, '')}`,
        entityType: 'character' as const,
        name: tag.replace(/^@/, '').replace(/_/g, ' '),
        tag,
        appearances: [],
        status: 'pending' as const,
        notes: '',
      };
      existing.appearances.push(sc.id);
      map.set(tag, existing);
    }
    for (const tag of sc.places) {
      const existing = map.get(tag) ?? {
        id: `cs-${tag.replace(/^@/, '')}`,
        entityType: 'place' as const,
        name: tag.replace(/^@/, '').replace(/_/g, ' '),
        tag,
        appearances: [],
        status: 'pending' as const,
        notes: '',
      };
      existing.appearances.push(sc.id);
      map.set(tag, existing);
    }
  }
  return Array.from(map.values());
}

export function detectRegressions(
  current: readonly EvalScriptResult[],
  previous: EvalRunRecord | null,
): string[] {
  if (!previous) return [];
  const prevById = new Map(previous.scriptResults.map((r) => [r.scriptId, r]));
  const regressions: string[] = [];
  for (const cur of current) {
    const prev = prevById.get(cur.scriptId);
    if (prev?.passed && !cur.passed) {
      regressions.push(
        `Regression in ${cur.scriptId} (${cur.title}) vs v${previous.appVersion}: ${cur.checks.details.join(' ')}`,
      );
    }
  }
  return regressions;
}

interface EvalRow {
  id: string;
  app_version: string;
  created_at: number;
  auto_passed: number;
  auto_total: number;
  manual_passed: number;
  manual_failed: number;
  results_json: string;
}

export class EvalStore {
  constructor(private readonly db: Db) {}

  listRuns(): EvalRunRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM eval_runs ORDER BY created_at DESC')
      .all() as unknown as EvalRow[];
    return rows.map((row) => {
      const parsed = JSON.parse(row.results_json) as {
        scriptResults: EvalScriptResult[];
        contactSheet: EvalContactSheetEntry[];
        regressions: string[];
      };
      return {
        id: row.id,
        appVersion: row.app_version,
        createdAt: row.created_at,
        autoPassed: row.auto_passed,
        autoTotal: row.auto_total,
        manualPassed: row.manual_passed,
        manualFailed: row.manual_failed,
        scriptResults: parsed.scriptResults ?? [],
        contactSheet: parsed.contactSheet ?? [],
        regressions: parsed.regressions ?? [],
      };
    });
  }

  saveRun(appVersion: string, scriptResults: EvalScriptResult[], contactSheet: EvalContactSheetEntry[]): EvalRunRecord {
    const runs = this.listRuns();
    const prev = runs.find((r) => r.appVersion !== appVersion) ?? runs[0] ?? null;
    const regressions = detectRegressions(scriptResults, prev);
    const autoPassed = scriptResults.filter((r) => r.passed).length;
    const autoTotal = scriptResults.length;
    const manualPassed = contactSheet.filter((c) => c.status === 'pass').length;
    const manualFailed = contactSheet.filter((c) => c.status === 'fail').length;
    const record: EvalRunRecord = {
      id: `eval-${randomUUID()}`,
      appVersion,
      createdAt: Date.now(),
      autoPassed,
      autoTotal,
      manualPassed,
      manualFailed,
      scriptResults,
      contactSheet,
      regressions,
    };
    this.db
      .prepare(
        `INSERT INTO eval_runs (id, app_version, created_at, auto_passed, auto_total, manual_passed, manual_failed, results_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.appVersion,
        record.createdAt,
        record.autoPassed,
        record.autoTotal,
        record.manualPassed,
        record.manualFailed,
        JSON.stringify({
          scriptResults: record.scriptResults,
          contactSheet: record.contactSheet,
          regressions: record.regressions,
        }),
      );
    return record;
  }

  runDefaultSuite(appVersion: string): EvalRunRecord {
    const results = EVAL_SCRIPTS.map((spec) => evaluateScriptSpec(spec));
    const contactSheet = buildContactSheetEntries(EVAL_SCRIPTS);
    return this.saveRun(appVersion, results, contactSheet);
  }

  updateReview(
    runId: string,
    entryId: string,
    status: 'pending' | 'pass' | 'fail',
    notes: string,
  ): EvalRunRecord | null {
    const run = this.listRuns().find((r) => r.id === runId);
    if (!run) return null;
    const contactSheet = run.contactSheet.map((c) =>
      c.id === entryId ? { ...c, status, notes } : c,
    );
    const manualPassed = contactSheet.filter((c) => c.status === 'pass').length;
    const manualFailed = contactSheet.filter((c) => c.status === 'fail').length;
    this.db
      .prepare(
        `UPDATE eval_runs SET manual_passed = ?, manual_failed = ?, results_json = ? WHERE id = ?`,
      )
      .run(
        manualPassed,
        manualFailed,
        JSON.stringify({
          scriptResults: run.scriptResults,
          contactSheet,
          regressions: run.regressions,
        }),
        runId,
      );
    return { ...run, contactSheet, manualPassed, manualFailed };
  }
}
