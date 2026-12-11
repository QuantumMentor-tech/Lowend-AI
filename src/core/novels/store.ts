import { randomUUID } from 'node:crypto';
import type { Db } from '../db/sqlite';
import type { NovelChapter, NovelSaveInput, NovelVersion } from '../../shared/libraries';

interface ChapterRow {
  id: string;
  project_id: string;
  project_title: string;
  season_number: number;
  chapter_number: number;
  title: string;
  text: string;
  audio_path: string | null;
  audio_voice: string | null;
  audio_duration_sec: number | null;
  version: number;
  created_at: number;
  updated_at: number;
}

interface VersionRow {
  id: string;
  chapter_id: string;
  version: number;
  title: string;
  text: string;
  audio_path: string | null;
  audio_voice: string | null;
  note: string;
  created_at: number;
}

function rowToChapter(row: ChapterRow): NovelChapter {
  return {
    id: row.id,
    projectId: row.project_id,
    projectTitle: row.project_title,
    seasonNumber: row.season_number,
    chapterNumber: row.chapter_number,
    title: row.title,
    text: row.text,
    audioPath: row.audio_path,
    audioVoice: row.audio_voice,
    audioDurationSec: row.audio_duration_sec,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface NovelListFilter {
  projectId?: string;
  seasonNumber?: number;
  query?: string;
}

export class NovelStore {
  constructor(private readonly db: Db) {}

  list(filter: NovelListFilter = {}): NovelChapter[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM novel_chapters
         ORDER BY project_title ASC, season_number ASC, chapter_number ASC, updated_at DESC`,
      )
      .all() as unknown as ChapterRow[];

    let items = rows.map(rowToChapter);
    if (filter.projectId) {
      items = items.filter((item) => item.projectId === filter.projectId);
    }
    if (filter.seasonNumber !== undefined) {
      items = items.filter((item) => item.seasonNumber === filter.seasonNumber);
    }
    if (filter.query && filter.query.trim()) {
      const q = filter.query.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.projectTitle.toLowerCase().includes(q) ||
          item.text.toLowerCase().includes(q) ||
          `s${item.seasonNumber} e${item.chapterNumber}`.includes(q),
      );
    }
    return items;
  }

  get(id: string): NovelChapter | null {
    const row = this.db
      .prepare('SELECT * FROM novel_chapters WHERE id = ?')
      .get(id) as unknown as ChapterRow | undefined;
    return row ? rowToChapter(row) : null;
  }

  private recordVersion(chapter: NovelChapter, note: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO novel_versions (
          id, chapter_id, version, title, text, audio_path, audio_voice, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        chapter.id,
        chapter.version,
        chapter.title,
        chapter.text,
        chapter.audioPath,
        chapter.audioVoice,
        note,
        now,
      );
  }

  save(input: NovelSaveInput): NovelChapter {
    const now = Date.now();
    const existing = input.id ? this.get(input.id) : null;

    if (!existing) {
      const chapter: NovelChapter = {
        id: input.id ?? `novel-${randomUUID()}`,
        projectId: input.projectId,
        projectTitle: input.projectTitle?.trim() || input.projectId,
        seasonNumber: Math.max(1, Math.floor(input.seasonNumber || 1)),
        chapterNumber: Math.max(1, Math.floor(input.chapterNumber || 1)),
        title: input.title.trim() || `Chapter ${input.chapterNumber || 1}`,
        text: input.text,
        audioPath: input.audioPath ?? null,
        audioVoice: input.audioVoice ?? null,
        audioDurationSec: input.audioDurationSec ?? null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.db
        .prepare(
          `INSERT INTO novel_chapters (
            id, project_id, project_title, season_number, chapter_number, title, text,
            audio_path, audio_voice, audio_duration_sec, version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          chapter.id,
          chapter.projectId,
          chapter.projectTitle,
          chapter.seasonNumber,
          chapter.chapterNumber,
          chapter.title,
          chapter.text,
          chapter.audioPath,
          chapter.audioVoice,
          chapter.audioDurationSec,
          chapter.version,
          chapter.createdAt,
          chapter.updatedAt,
        );
      this.recordVersion(chapter, input.note ?? 'Created', now);
      return chapter;
    }

    const updated: NovelChapter = {
      ...existing,
      projectId: input.projectId || existing.projectId,
      projectTitle: input.projectTitle?.trim() || existing.projectTitle,
      seasonNumber: Math.max(1, Math.floor(input.seasonNumber || existing.seasonNumber)),
      chapterNumber: Math.max(1, Math.floor(input.chapterNumber || existing.chapterNumber)),
      title: input.title.trim() || existing.title,
      text: input.text,
      audioPath: input.audioPath !== undefined ? input.audioPath : existing.audioPath,
      audioVoice: input.audioVoice !== undefined ? input.audioVoice : existing.audioVoice,
      audioDurationSec:
        input.audioDurationSec !== undefined ? input.audioDurationSec : existing.audioDurationSec,
      version: existing.version + 1,
      updatedAt: now,
    };

    this.db
      .prepare(
        `UPDATE novel_chapters SET
          project_id = ?, project_title = ?, season_number = ?, chapter_number = ?,
          title = ?, text = ?, audio_path = ?, audio_voice = ?, audio_duration_sec = ?,
          version = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        updated.projectId,
        updated.projectTitle,
        updated.seasonNumber,
        updated.chapterNumber,
        updated.title,
        updated.text,
        updated.audioPath,
        updated.audioVoice,
        updated.audioDurationSec,
        updated.version,
        updated.updatedAt,
        updated.id,
      );
    this.recordVersion(
      updated,
      input.note ?? (input.regenerate ? 'Regenerated' : 'Updated'),
      now,
    );
    return updated;
  }

  delete(id: string): boolean {
    const info = this.db.prepare('DELETE FROM novel_chapters WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  versions(chapterId: string): NovelVersion[] {
    const rows = this.db
      .prepare('SELECT * FROM novel_versions WHERE chapter_id = ? ORDER BY version DESC')
      .all(chapterId) as unknown as VersionRow[];
    return rows.map((row) => ({
      id: row.id,
      chapterId: row.chapter_id,
      version: row.version,
      title: row.title,
      text: row.text,
      audioPath: row.audio_path,
      audioVoice: row.audio_voice,
      note: row.note,
      createdAt: row.created_at,
    }));
  }

  restoreVersion(chapterId: string, version: number): NovelChapter {
    const current = this.get(chapterId);
    if (!current) throw new Error(`Novel chapter not found: ${chapterId}`);
    const target = this.versions(chapterId).find((v) => v.version === version);
    if (!target) throw new Error(`Version ${version} not found for chapter ${chapterId}`);
    return this.save({
      id: chapterId,
      projectId: current.projectId,
      projectTitle: current.projectTitle,
      seasonNumber: current.seasonNumber,
      chapterNumber: current.chapterNumber,
      title: target.title,
      text: target.text,
      audioPath: target.audioPath,
      audioVoice: target.audioVoice,
      note: `Restored from v${version}`,
    });
  }
}
