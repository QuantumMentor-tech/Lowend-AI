// The saved music plan. Storing picks (track ids per chapter, one SFX per scene)
// rather than absolute times means editing a script never invalidates the plan:
// the times are recomputed from the scenes when the timeline is built.
import type { Db } from '../db/sqlite';
import type { MusicPlan } from '../../shared/music';

export class MusicPlanStore {
  constructor(private readonly db: Db) {}

  save(plan: MusicPlan, now = Date.now()): void {
    this.db
      .prepare(
        'INSERT INTO music_plans (project_id, plan, updated_at) VALUES (?, ?, ?)' +
          ' ON CONFLICT(project_id) DO UPDATE SET plan = excluded.plan, updated_at = excluded.updated_at',
      )
      .run(plan.projectId, JSON.stringify(plan), now);
  }

  get(projectId: string): MusicPlan | null {
    const row = this.db.prepare('SELECT plan FROM music_plans WHERE project_id = ?').get(projectId) as
      { plan: string } | undefined;
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.plan) as MusicPlan;
      return parsed && parsed.version === 1 ? parsed : null;
    } catch {
      return null;
    }
  }

  remove(projectId: string): void {
    this.db.prepare('DELETE FROM music_plans WHERE project_id = ?').run(projectId);
  }
}
