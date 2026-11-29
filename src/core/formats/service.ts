// Format plans as the pipeline consumes them. A rhyme, a doodle and a trailer
// all become ordinary "scenes" (narration + picture prompt + a duration), so the
// existing narration, picture and timeline steps need no special cases.
import type { Db } from '../db/sqlite';
import type { DoodlePlan, RhymePlan, TrailerCut, VideoFormatId } from '../../shared/formats';

export interface FormatScene {
  idx: number;
  chapter: string;
  narration: string;
  imgPrompt: string;
  /** Length the timeline should give this scene when no audio exists. */
  durationSec: number;
  /** On-screen card text for the doodle look. */
  card?: string | null;
}

/**
 * A rhyme becomes one scene per picture beat. The sung lyric is the narration, so
 * the voice track and the karaoke captions are produced from the same words.
 */
export function rhymeScenes(plan: RhymePlan): FormatScene[] {
  return plan.beats.map((beat) => ({
    idx: beat.index,
    chapter: 'Verse ' + (beat.stanza + 1),
    narration: beat.lines.map((line) => line.text).join(' '),
    imgPrompt: beat.picturePrompt,
    durationSec: beat.durationSec,
  }));
}

/** A doodle becomes one scene per beat, with its card text carried along. */
export function doodleScenes(plan: DoodlePlan): FormatScene[] {
  return plan.beats.map((beat) => ({
    idx: beat.index,
    chapter: 'Beat ' + (beat.index + 1),
    narration: beat.text,
    imgPrompt: beat.picturePrompt,
    durationSec: beat.durationSec,
    card: beat.card,
  }));
}

/** A trailer cut becomes one scene per beat, in the cut's own order. */
export function trailerScenes(cut: TrailerCut): FormatScene[] {
  return cut.beats.map((beat) => ({
    idx: beat.index,
    chapter: beat.kind,
    narration: beat.text,
    imgPrompt: beat.picturePrompt,
    durationSec: beat.durationSec,
  }));
}

export class FormatPlanStore {
  constructor(private readonly db: Db) {}

  save(projectId: string, format: VideoFormatId, plan: unknown, now = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO format_plans (project_id, format, plan, updated_at) VALUES (?, ?, ?, ?)' +
          ' ON CONFLICT(project_id, format) DO UPDATE SET plan = excluded.plan, updated_at = excluded.updated_at',
      )
      .run(projectId, format, JSON.stringify(plan), now);
  }

  get<T>(projectId: string, format: VideoFormatId): T | null {
    const row = this.db
      .prepare('SELECT plan FROM format_plans WHERE project_id = ? AND format = ?')
      .get(projectId, format) as { plan: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.plan) as T;
    } catch {
      return null;
    }
  }

  remove(projectId: string, format?: VideoFormatId): void {
    if (format) {
      this.db.prepare('DELETE FROM format_plans WHERE project_id = ? AND format = ?').run(projectId, format);
      return;
    }
    this.db.prepare('DELETE FROM format_plans WHERE project_id = ?').run(projectId);
  }
}
