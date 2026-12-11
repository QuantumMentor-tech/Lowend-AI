// SQLite persistence for Studio titles: snapshot, format-aware progress,
// approvals, folders and the continuity ledger.
import { createHash } from 'node:crypto';
import type { Db } from '../db/sqlite';
import {
  type StudioApproval,
  type StudioFormatSettings,
  type StudioLibraryEntry,
  type StudioProgress,
  type StudioProjectState,
  type StudioProjectType,
  type StudioSnapshot,
  type StudioStage,
  type StudioSummary,
} from '../../shared/studio';
import { clampProgress, normalizeFormat, progressText } from './format';

interface ProjectRow {
  project_id: string;
  title: string;
  type: string;
  format_json: string;
  snapshot_json: string;
  stage: string;
  created_at: number;
  updated_at: number;
}

interface ProgressRow {
  completed_seasons: number;
  completed_episodes: number;
  completed_parts: number;
  current_season: number;
  current_episode: number;
  current_part: number;
  stage: string;
  updated_at: number;
}

interface ApprovalRow {
  stage: string;
  version_hash: string;
  user: string;
  created_at: number;
  stale: number;
}

interface SummaryRow {
  id: string;
  season: number;
  episode: number;
  summary_json: string;
  approved: number;
  version_hash: string;
  updated_at: number;
}

interface FolderRow {
  root: string;
  folder_name: string;
  folder_path: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function emptySnapshot(title: string): StudioSnapshot {
  return {
    form: { mode: 'single', preset: 'story', title, thumbnail: '', script: '', topic: '' },
    project: { title, thumbnail: '', cast: [], places: [], scenes: [] },
    look: null,
    myStyleId: null,
    lyrics: '',
    view: 'create',
    focusScene: null,
  };
}

function progressOf(row: ProgressRow | undefined, stage: StudioStage): StudioProgress {
  return {
    completedSeasons: row?.completed_seasons ?? 0,
    completedEpisodes: row?.completed_episodes ?? 0,
    completedParts: row?.completed_parts ?? 0,
    currentSeason: row?.current_season ?? 1,
    currentEpisode: row?.current_episode ?? 1,
    currentPart: row?.current_part ?? 1,
    stage,
    updatedAt: row?.updated_at ?? Date.now(),
  };
}

function summaryFromRow(row: SummaryRow): StudioSummary {
  const data = parseJson<Partial<StudioSummary>>(row.summary_json, {});
  return {
    id: row.id,
    season: row.season,
    episode: row.episode,
    events: Array.isArray(data.events) ? data.events.map(String) : [],
    characterStates: Array.isArray(data.characterStates)
      ? data.characterStates.map((entry) => ({ character: String(entry.character ?? ''), state: String(entry.state ?? '') }))
      : [],
    relationshipChanges: Array.isArray(data.relationshipChanges)
      ? data.relationshipChanges.map((entry) => ({ pair: String(entry.pair ?? ''), change: String(entry.change ?? '') }))
      : [],
    openThreads: Array.isArray(data.openThreads) ? data.openThreads.map(String) : [],
    sceneCitations: Array.isArray(data.sceneCitations)
      ? data.sceneCitations.map(Number).filter((value) => Number.isFinite(value))
      : [],
    approved: row.approved === 1,
    versionHash: row.version_hash,
    updatedAt: row.updated_at,
  };
}

export function studioSummaryHash(summary: Omit<StudioSummary, 'approved' | 'versionHash' | 'updatedAt'>): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        season: summary.season,
        episode: summary.episode,
        events: summary.events,
        characterStates: summary.characterStates,
        relationshipChanges: summary.relationshipChanges,
        openThreads: summary.openThreads,
        sceneCitations: summary.sceneCitations,
      }),
    )
    .digest('hex');
}

export class StudioStore {
  constructor(private readonly db: Db) {}

  create(input: {
    projectId: string;
    title: string;
    type: StudioProjectType;
    format?: Partial<StudioFormatSettings>;
    snapshot?: StudioSnapshot;
    folder?: { root: string; folderName: string; folderPath: string } | null;
  }): StudioProjectState {
    const now = Date.now();
    const format = normalizeFormat(input.type, input.format);
    const snapshot = input.snapshot ?? emptySnapshot(input.title);
    this.db
      .prepare(
        'INSERT INTO studio_projects (project_id, title, type, format_json, snapshot_json, stage, created_at, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(input.projectId, input.title, input.type, JSON.stringify(format), JSON.stringify(snapshot), 'script', now, now);
    this.db
      .prepare(
        'INSERT INTO studio_progress (project_id, completed_seasons, completed_episodes, completed_parts,' +
          ' current_season, current_episode, current_part, stage, updated_at)' +
          ' VALUES (?, 0, 0, 0, 1, 1, 1, ?, ?)',
      )
      .run(input.projectId, 'script', now);
    this.db
      .prepare('INSERT INTO studio_continuity (project_id, bible_text, bible_approved, bible_hash, updated_at) VALUES (?, ?, 0, ?, ?)')
      .run(input.projectId, '', '', now);
    if (input.folder) {
      this.db
        .prepare(
          'INSERT INTO studio_folders (project_id, root, folder_name, folder_path, created_at, updated_at)' +
            ' VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(input.projectId, input.folder.root, input.folder.folderName, input.folder.folderPath, now, now);
    }
    return this.get(input.projectId)!;
  }

  get(projectId: string): StudioProjectState | null {
    const row = this.db.prepare('SELECT * FROM studio_projects WHERE project_id = ?').get(projectId) as
      | ProjectRow
      | undefined;
    if (!row) return null;
    const progressRow = this.db.prepare('SELECT * FROM studio_progress WHERE project_id = ?').get(projectId) as
      | ProgressRow
      | undefined;
    const stage = (row.stage as StudioStage) ?? 'script';
    const format = normalizeFormat(row.type as StudioProjectType, parseJson(row.format_json, {}));
    const approvals = (
      this.db
        .prepare('SELECT stage, version_hash, user, created_at, stale FROM studio_approvals WHERE project_id = ? ORDER BY created_at DESC')
        .all(projectId) as unknown as ApprovalRow[]
    ).map(
      (approval): StudioApproval => ({
        stage: approval.stage as StudioStage,
        versionHash: approval.version_hash,
        user: approval.user,
        time: approval.created_at,
        stale: approval.stale === 1,
      }),
    );
    const folderRow = this.db.prepare('SELECT root, folder_name, folder_path FROM studio_folders WHERE project_id = ?').get(projectId) as
      | FolderRow
      | undefined;
    const bibleRow = this.db
      .prepare('SELECT bible_text, bible_approved, bible_hash, updated_at FROM studio_continuity WHERE project_id = ?')
      .get(projectId) as { bible_text: string; bible_approved: number; bible_hash: string; updated_at: number } | undefined;
    const summaries = (
      this.db.prepare('SELECT * FROM studio_summaries WHERE project_id = ? ORDER BY season, episode').all(projectId) as unknown as SummaryRow[]
    ).map(summaryFromRow);
    return {
      projectId: row.project_id,
      title: row.title,
      type: row.type as StudioProjectType,
      format,
      snapshot: parseJson(row.snapshot_json, emptySnapshot(row.title)),
      progress: clampProgress(row.type as StudioProjectType, format, progressOf(progressRow, stage)),
      stage,
      stages: [],
      approvals,
      folder: folderRow ? { root: folderRow.root, folderName: folderRow.folder_name, folderPath: folderRow.folder_path } : null,
      bible: bibleRow
        ? {
            text: bibleRow.bible_text,
            approved: bibleRow.bible_approved === 1,
            versionHash: bibleRow.bible_hash,
            updatedAt: bibleRow.updated_at,
          }
        : { text: '', approved: false, versionHash: '', updatedAt: 0 },
      summaries,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  list(): StudioLibraryEntry[] {
    const rows = this.db
      .prepare(
        'SELECT p.project_id, p.title, p.type, p.format_json, p.stage, p.updated_at,' +
          ' g.completed_seasons, g.completed_episodes, g.completed_parts,' +
          ' g.current_season, g.current_episode, g.current_part, f.folder_path' +
          ' FROM studio_projects p' +
          ' LEFT JOIN studio_progress g ON g.project_id = p.project_id' +
          ' LEFT JOIN studio_folders f ON f.project_id = p.project_id' +
          ' ORDER BY p.updated_at DESC',
      )
      .all() as unknown as (ProjectRow & Partial<ProgressRow> & { folder_path: string | null })[];
    return rows.map((row) => {
      const type = row.type as StudioProjectType;
      const format = normalizeFormat(type, parseJson(row.format_json, {}));
      const progress = progressOf(row as unknown as ProgressRow, row.stage as StudioStage);
      return {
        projectId: row.project_id,
        title: row.title,
        type,
        progressText: progressText(type, format, progress),
        completedSeasons: progress.completedSeasons,
        completedEpisodes: progress.completedEpisodes,
        completedParts: progress.completedParts,
        currentSeason: progress.currentSeason,
        currentEpisode: progress.currentEpisode,
        currentPart: progress.currentPart,
        format,
        lastStage: (row.stage as StudioStage) ?? 'script',
        updatedAt: row.updated_at,
        folderPath: row.folder_path ?? null,
      };
    });
  }

  saveSnapshot(projectId: string, snapshot: StudioSnapshot, stage: StudioStage, progress?: Partial<StudioProgress>): void {
    const now = Date.now();
    this.db
      .prepare('UPDATE studio_projects SET snapshot_json = ?, stage = ?, updated_at = ? WHERE project_id = ?')
      .run(JSON.stringify(snapshot), stage, now, projectId);
    this.db.prepare('UPDATE studio_progress SET stage = ?, updated_at = ? WHERE project_id = ?').run(stage, now, projectId);
    if (progress) {
      const current = this.get(projectId);
      if (current) {
        const next = clampProgress(current.type, current.format, { ...current.progress, ...progress, stage, updatedAt: now });
        this.db
          .prepare(
            'UPDATE studio_progress SET current_season = ?, current_episode = ?, current_part = ?,' +
              ' completed_seasons = ?, completed_episodes = ?, completed_parts = ?, updated_at = ? WHERE project_id = ?',
          )
          .run(
            next.currentSeason,
            next.currentEpisode,
            next.currentPart,
            next.completedSeasons,
            next.completedEpisodes,
            next.completedParts,
            now,
            projectId,
          );
      }
    }
  }

  setPosition(
    projectId: string,
    position: Partial<
      Pick<
        StudioProgress,
        | 'currentSeason'
        | 'currentEpisode'
        | 'currentPart'
        | 'completedSeasons'
        | 'completedEpisodes'
        | 'completedParts'
        | 'stage'
      >
    >,
  ): void {
    const current = this.get(projectId);
    if (!current) return;
    const now = Date.now();
    const next = clampProgress(current.type, current.format, { ...current.progress, ...position, updatedAt: now });
    const stage = (position.stage ?? current.stage) as StudioStage;
    this.db
      .prepare(
        'UPDATE studio_progress SET completed_seasons = ?, completed_episodes = ?, completed_parts = ?,' +
          ' current_season = ?, current_episode = ?, current_part = ?, stage = ?, updated_at = ? WHERE project_id = ?',
      )
      .run(
        next.completedSeasons,
        next.completedEpisodes,
        next.completedParts,
        next.currentSeason,
        next.currentEpisode,
        next.currentPart,
        stage,
        now,
        projectId,
      );
    this.db.prepare('UPDATE studio_projects SET stage = ?, updated_at = ? WHERE project_id = ?').run(stage, now, projectId);
  }

  addApproval(projectId: string, stage: StudioStage, versionHash: string, user: string): void {
    const now = Date.now();
    this.db
      .prepare('UPDATE studio_approvals SET stale = 1 WHERE project_id = ? AND stage = ? AND stale = 0')
      .run(projectId, stage);
    this.db
      .prepare(
        'INSERT INTO studio_approvals (id, project_id, stage, version_hash, user, created_at, stale) VALUES (?, ?, ?, ?, ?, ?, 0)',
      )
      .run(`${projectId}:${stage}:${now}`, projectId, stage, versionHash, user, now);
    this.db.prepare('UPDATE studio_projects SET updated_at = ? WHERE project_id = ?').run(now, projectId);
  }

  markStale(projectId: string, stages: StudioStage[]): void {
    for (const stage of stages) {
      this.db
        .prepare('UPDATE studio_approvals SET stale = 1 WHERE project_id = ? AND stage = ?')
        .run(projectId, stage);
    }
  }

  rename(projectId: string, title: string): void {
    this.db.prepare('UPDATE studio_projects SET title = ?, updated_at = ? WHERE project_id = ?').run(title, Date.now(), projectId);
  }

  setFolder(projectId: string, folder: { root: string; folderName: string; folderPath: string }): void {
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO studio_folders (project_id, root, folder_name, folder_path, created_at, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id) DO UPDATE SET root = excluded.root, folder_name = excluded.folder_name,' +
          ' folder_path = excluded.folder_path, updated_at = excluded.updated_at',
      )
      .run(projectId, folder.root, folder.folderName, folder.folderPath, now, now);
  }

  folderNames(root: string): string[] {
    const rows = this.db.prepare('SELECT folder_name FROM studio_folders WHERE root = ?').all(root) as unknown as {
      folder_name: string;
    }[];
    return rows.map((row) => row.folder_name);
  }

  saveBible(projectId: string, text: string, approved: boolean, hash: string): void {
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO studio_continuity (project_id, bible_text, bible_approved, bible_hash, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id) DO UPDATE SET bible_text = excluded.bible_text,' +
          ' bible_approved = excluded.bible_approved, bible_hash = excluded.bible_hash, updated_at = excluded.updated_at',
      )
      .run(projectId, text, approved ? 1 : 0, hash, now);
  }

  saveSummary(projectId: string, input: Omit<StudioSummary, 'approved' | 'versionHash' | 'updatedAt'>, approved = false): StudioSummary {
    const hash = studioSummaryHash(input);
    const now = Date.now();
    const id = `${projectId}:${input.season}:${input.episode}`;
    this.db
      .prepare(
        'INSERT INTO studio_summaries (id, project_id, season, episode, summary_json, approved, version_hash, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id, season, episode) DO UPDATE SET summary_json = excluded.summary_json,' +
          ' approved = excluded.approved, version_hash = excluded.version_hash, updated_at = excluded.updated_at',
      )
      .run(id, projectId, input.season, input.episode, JSON.stringify(input), approved ? 1 : 0, hash, now);
    return { ...input, id, approved, versionHash: hash, updatedAt: now };
  }

  approveSummary(projectId: string, summaryId: string): void {
    this.db
      .prepare('UPDATE studio_summaries SET approved = 1, updated_at = ? WHERE project_id = ? AND id = ?')
      .run(Date.now(), projectId, summaryId);
  }

  summaryById(projectId: string, summaryId: string): StudioSummary | null {
    const row = this.db
      .prepare('SELECT * FROM studio_summaries WHERE project_id = ? AND id = ?')
      .get(projectId, summaryId) as SummaryRow | undefined;
    return row ? summaryFromRow(row) : null;
  }
}
