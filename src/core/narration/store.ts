import type { Db } from '../db/sqlite';
import type { TimedWord } from '../audio/srt';
import type { CaptionInfo, NarrationSegment, SceneAudioInfo } from '../../shared/providers';

interface SceneAudioRow {
  project_id: string;
  scene_idx: number;
  scene_path: string | null;
  duration_sec: number;
  segments_json: string;
  voice_mode: string;
  updated_at: number;
}

function parseSegments(json: string): NarrationSegment[] {
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? (value as NarrationSegment[]) : [];
  } catch {
    return [];
  }
}

export class SceneAudioStore {
  constructor(private readonly db: Db) {}

  upsert(info: SceneAudioInfo): void {
    this.db
      .prepare(
        'INSERT INTO scene_audio (project_id, scene_idx, scene_path, duration_sec, segments_json, voice_mode, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id, scene_idx) DO UPDATE SET' +
          '   scene_path = excluded.scene_path, duration_sec = excluded.duration_sec,' +
          '   segments_json = excluded.segments_json, voice_mode = excluded.voice_mode, updated_at = excluded.updated_at',
      )
      .run(
        info.projectId,
        info.sceneIdx,
        info.scenePath,
        info.durationSec,
        JSON.stringify(info.segments),
        info.voiceMode,
        info.updatedAt,
      );
  }

  get(projectId: string, sceneIdx: number): SceneAudioInfo | null {
    const row = this.db
      .prepare('SELECT * FROM scene_audio WHERE project_id = ? AND scene_idx = ?')
      .get(projectId, sceneIdx) as unknown as SceneAudioRow | undefined;
    return row ? toInfo(row) : null;
  }

  list(projectId: string): SceneAudioInfo[] {
    const rows = this.db
      .prepare('SELECT * FROM scene_audio WHERE project_id = ? ORDER BY scene_idx ASC')
      .all(projectId) as unknown as SceneAudioRow[];
    return rows.map(toInfo);
  }

  clear(projectId: string): void {
    this.db.prepare('DELETE FROM scene_audio WHERE project_id = ?').run(projectId);
    this.db.prepare('DELETE FROM captions WHERE project_id = ?').run(projectId);
  }

  saveCaptions(info: CaptionInfo & { words?: unknown }): void {
    this.db
      .prepare(
        'INSERT INTO captions (project_id, srt_path, cue_count, word_count, words_json, updated_at)' +
          ' VALUES (?, ?, ?, ?, ?, ?)' +
          ' ON CONFLICT(project_id) DO UPDATE SET srt_path = excluded.srt_path, cue_count = excluded.cue_count,' +
          '   word_count = excluded.word_count, words_json = excluded.words_json, updated_at = excluded.updated_at',
      )
      .run(
        info.projectId,
        info.srtPath,
        info.cueCount,
        info.wordCount,
        JSON.stringify(info.words ?? []),
        info.updatedAt,
      );
  }

  getCaptions(projectId: string): CaptionInfo | null {
    const row = this.db.prepare('SELECT * FROM captions WHERE project_id = ?').get(projectId) as unknown as
      { project_id: string; srt_path: string; cue_count: number; word_count: number; updated_at: number } | undefined;
    if (!row) return null;
    return {
      projectId: row.project_id,
      srtPath: row.srt_path,
      cueCount: row.cue_count,
      wordCount: row.word_count,
      updatedAt: row.updated_at,
    };
  }

  /** Word timestamps already measured for this project (absolute, from scene 0). */
  getCaptionWords(projectId: string): TimedWord[] {
    const row = this.db.prepare('SELECT words_json FROM captions WHERE project_id = ?').get(projectId) as unknown as
      { words_json: string } | undefined;
    return row ? parseWords(row.words_json) : [];
  }
}

function parseWords(json: string): TimedWord[] {
  try {
    const value = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    const words: TimedWord[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== 'object') continue;
      const word = entry as Record<string, unknown>;
      const text = typeof word.text === 'string' ? word.text : '';
      const start = typeof word.start === 'number' ? word.start : Number(word.start);
      const end = typeof word.end === 'number' ? word.end : Number(word.end);
      if (!text || !Number.isFinite(start) || !Number.isFinite(end)) continue;
      words.push({ text, start, end: Math.max(end, start) });
    }
    return words.sort((a, b) => a.start - b.start);
  } catch {
    return [];
  }
}

function toInfo(row: SceneAudioRow): SceneAudioInfo {
  return {
    projectId: row.project_id,
    sceneIdx: row.scene_idx,
    scenePath: row.scene_path,
    durationSec: row.duration_sec,
    segments: parseSegments(row.segments_json),
    voiceMode: (row.voice_mode === 'per-character' ? 'per-character' : 'one') as SceneAudioInfo['voiceMode'],
    updatedAt: row.updated_at,
  };
}
