import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/sqlite';
import type { EditorTimeline } from '../../shared/editor';
import type {
  ScreeningEpisode,
  ScreeningExportFormat,
  ScreeningExportResult,
  ScreeningScene,
  ScreeningTake,
} from '../../shared/screening';
import { buildTimelineFromEpisode, exportTimelineJson } from '../editor/contract';
import { buildEdl, buildEditorSrt, buildFcpXml, buildPremiereXml } from '../editor/exports';
import { sanitizeFolderName } from '../studio/folders';

interface EpisodeRow {
  id: string;
  project_id: string;
  season_number: number;
  episode_number: number;
  title: string;
  approved: number;
  approved_at: number | null;
  model_id: string;
  stitched_video_path: string | null;
  scenes_json: string;
  timeline_json: string | null;
  created_at: number;
  updated_at: number;
}

function rowToEpisode(row: EpisodeRow): ScreeningEpisode {
  return {
    id: row.id,
    projectId: row.project_id,
    seasonNumber: row.season_number,
    episodeNumber: row.episode_number,
    title: row.title,
    approved: row.approved === 1,
    approvedAt: row.approved_at,
    modelId: row.model_id,
    stitchedVideoPath: row.stitched_video_path,
    scenes: JSON.parse(row.scenes_json) as ScreeningScene[],
    timeline: row.timeline_json ? (JSON.parse(row.timeline_json) as EditorTimeline) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ScreeningStore {
  constructor(private readonly db: Db) {}

  list(projectId?: string): ScreeningEpisode[] {
    const rows = projectId
      ? (this.db
          .prepare(
            'SELECT * FROM screening_episodes WHERE project_id = ? ORDER BY season_number ASC, episode_number ASC, updated_at DESC',
          )
          .all(projectId) as unknown as EpisodeRow[])
      : (this.db
          .prepare(
            'SELECT * FROM screening_episodes ORDER BY updated_at DESC, season_number ASC, episode_number ASC',
          )
          .all() as unknown as EpisodeRow[]);
    return rows.map(rowToEpisode);
  }

  get(id: string): ScreeningEpisode | null {
    const row = this.db
      .prepare('SELECT * FROM screening_episodes WHERE id = ?')
      .get(id) as unknown as EpisodeRow | undefined;
    return row ? rowToEpisode(row) : null;
  }

  save(input: Partial<ScreeningEpisode> & { projectId: string; title: string }): ScreeningEpisode {
    const now = Date.now();
    const existing = input.id ? this.get(input.id) : null;

    if (!existing) {
      const ep: ScreeningEpisode = {
        id: input.id ?? `scr-${randomUUID()}`,
        projectId: input.projectId,
        seasonNumber: input.seasonNumber ?? 1,
        episodeNumber: input.episodeNumber ?? 1,
        title: input.title,
        approved: input.approved ?? false,
        approvedAt: input.approvedAt ?? null,
        modelId: input.modelId ?? 'gemini-omni-1.2-flash',
        stitchedVideoPath: input.stitchedVideoPath ?? null,
        scenes: input.scenes ?? [],
        timeline: input.timeline ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.db
        .prepare(
          `INSERT INTO screening_episodes (
            id, project_id, season_number, episode_number, title, approved, approved_at,
            model_id, stitched_video_path, scenes_json, timeline_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ep.id,
          ep.projectId,
          ep.seasonNumber,
          ep.episodeNumber,
          ep.title,
          ep.approved ? 1 : 0,
          ep.approvedAt,
          ep.modelId,
          ep.stitchedVideoPath,
          JSON.stringify(ep.scenes),
          ep.timeline ? JSON.stringify(ep.timeline) : null,
          ep.createdAt,
          ep.updatedAt,
        );
      return ep;
    }

    const updated: ScreeningEpisode = {
      ...existing,
      ...input,
      id: existing.id,
      updatedAt: now,
    };
    this.db
      .prepare(
        `UPDATE screening_episodes SET
          project_id = ?, season_number = ?, episode_number = ?, title = ?,
          approved = ?, approved_at = ?, model_id = ?, stitched_video_path = ?,
          scenes_json = ?, timeline_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        updated.projectId,
        updated.seasonNumber,
        updated.episodeNumber,
        updated.title,
        updated.approved ? 1 : 0,
        updated.approvedAt,
        updated.modelId,
        updated.stitchedVideoPath,
        JSON.stringify(updated.scenes),
        updated.timeline ? JSON.stringify(updated.timeline) : null,
        updated.updatedAt,
        updated.id,
      );
    return updated;
  }

  approveScene(episodeId: string, sceneIndex: number): ScreeningEpisode {
    const ep = this.get(episodeId);
    if (!ep) throw new Error(`Screening episode not found: ${episodeId}`);
    const scenes = ep.scenes.map((sc) =>
      sc.sceneIndex === sceneIndex ? { ...sc, approved: true } : sc,
    );
    return this.save({ ...ep, scenes });
  }

  addTakeAndActivate(
    episodeId: string,
    sceneIndex: number,
    take: Omit<ScreeningTake, 'takeNumber'>,
  ): { episode: ScreeningEpisode; take: ScreeningTake } {
    const ep = this.get(episodeId);
    if (!ep) throw new Error(`Screening episode not found: ${episodeId}`);

    let createdTake: ScreeningTake | null = null;
    const scenes = ep.scenes.map((sc) => {
      if (sc.sceneIndex !== sceneIndex) return sc;
      const takeNumber = sc.takes.length + 1;
      createdTake = { ...take, takeNumber };
      return {
        ...sc,
        approved: false,
        activeTakeId: createdTake.takeId,
        takes: [...sc.takes, createdTake],
      };
    });

    if (!createdTake) {
      throw new Error(`Scene ${sceneIndex} not found in episode ${episodeId}`);
    }

    const updated = this.save({ ...ep, approved: false, approvedAt: null, scenes });
    return { episode: updated, take: createdTake };
  }

  selectTake(episodeId: string, sceneIndex: number, takeId: string): ScreeningEpisode {
    const ep = this.get(episodeId);
    if (!ep) throw new Error(`Screening episode not found: ${episodeId}`);
    const scenes = ep.scenes.map((sc) => {
      if (sc.sceneIndex !== sceneIndex) return sc;
      if (!sc.takes.some((t) => t.takeId === takeId)) {
        throw new Error(`Take ${takeId} not found on scene ${sceneIndex}`);
      }
      return { ...sc, activeTakeId: takeId };
    });
    return this.save({ ...ep, scenes });
  }

  approveEpisode(episodeId: string): ScreeningEpisode {
    const ep = this.get(episodeId);
    if (!ep) throw new Error(`Screening episode not found: ${episodeId}`);
    const scenes = ep.scenes.map((sc) => ({ ...sc, approved: true }));
    return this.save({
      ...ep,
      approved: true,
      approvedAt: Date.now(),
      scenes,
    });
  }
}

export function exportScreeningEpisode(
  episode: ScreeningEpisode,
  format: ScreeningExportFormat,
  outDir: string,
): ScreeningExportResult {
  fs.mkdirSync(outDir, { recursive: true });
  const base = `S${episode.seasonNumber}E${episode.episodeNumber}_${sanitizeFolderName(episode.title)}`;
  const timeline = buildTimelineFromEpisode(episode);

  let ext = 'json';
  let content: Buffer | string = '';

  if (format === 'timeline_json') {
    ext = 'timeline.json';
    content = exportTimelineJson(timeline, episode.id);
  } else if (format === 'fcpxml') {
    ext = 'fcpxml';
    content = buildFcpXml(timeline);
  } else if (format === 'premiere') {
    ext = 'xml';
    content = buildPremiereXml(timeline);
  } else if (format === 'edl') {
    ext = 'edl';
    content = buildEdl(timeline);
  } else if (format === 'srt') {
    ext = 'srt';
    content = buildEditorSrt(timeline);
  } else {
    ext = 'mp4';
    if (episode.stitchedVideoPath && fs.existsSync(episode.stitchedVideoPath)) {
      content = fs.readFileSync(episode.stitchedVideoPath);
    } else {
      const clipBufs = episode.scenes
        .map((sc) => sc.takes.find((t) => t.takeId === sc.activeTakeId)?.clipPath)
        .filter((p): p is string => Boolean(p && fs.existsSync(p)))
        .map((p) => fs.readFileSync(p));
      content = clipBufs.length > 0 ? Buffer.concat(clipBufs) : Buffer.alloc(0);
    }
  }

  const outPath = path.join(outDir, `${base}.${ext}`);
  const buf = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  fs.writeFileSync(outPath, buf);
  return { path: outPath, format, bytes: buf.length };
}
