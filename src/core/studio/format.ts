// Format-aware progress for Studio titles. Pure, so the title library and the
// stage bar show the same position as the stored progress.
import {
  DEFAULT_STUDIO_FORMAT,
  PROJECT_TYPE_LABEL,
  type StudioFormatSettings,
  type StudioProgress,
  type StudioProjectType,
} from '../../shared/studio';

export function normalizeFormat(
  type: StudioProjectType,
  partial: Partial<StudioFormatSettings> | null | undefined,
): StudioFormatSettings {
  const base = DEFAULT_STUDIO_FORMAT[type];
  const num = (value: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  return {
    parts: num(partial?.parts, base.parts, 1, 12),
    seasons: num(partial?.seasons, base.seasons, 1, 20),
    episodesPerSeason: num(partial?.episodesPerSeason, base.episodesPerSeason, 1, 60),
    episodes: num(partial?.episodes, base.episodes, 1, 300),
    episodeSeconds: num(partial?.episodeSeconds, base.episodeSeconds, 15, 7200),
  };
}

export function clampProgress(
  type: StudioProjectType,
  format: StudioFormatSettings,
  progress: StudioProgress,
): StudioProgress {
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : min)));
  const seasons = type === 'film' || type === 'series' ? format.seasons : 1;
  const perSeason = type === 'series' ? format.episodesPerSeason : 1;
  const parts = type === 'film' ? format.parts : 1;
  return {
    ...progress,
    currentSeason: clamp(progress.currentSeason, 1, seasons),
    currentEpisode: clamp(progress.currentEpisode, 1, perSeason),
    currentPart: clamp(progress.currentPart, 1, parts),
    completedSeasons: clamp(progress.completedSeasons, 0, seasons),
    completedEpisodes: clamp(progress.completedEpisodes, 0, seasons * perSeason),
    completedParts: clamp(progress.completedParts, 0, parts),
  };
}

/** "S1 E3 of 10", "Part 2 of 4", "E3 of 12", "Standalone video". */
export function progressText(
  type: StudioProjectType,
  format: StudioFormatSettings,
  progress: Pick<StudioProgress, 'currentSeason' | 'currentEpisode' | 'currentPart'>,
): string {
  if (type === 'series') {
    return `S${progress.currentSeason} E${progress.currentEpisode} of ${format.episodesPerSeason}`;
  }
  if (type === 'film') {
    if (format.seasons > 1 && format.parts > 1) {
      return `S${progress.currentSeason} Part ${progress.currentPart} of ${format.parts}`;
    }
    if (format.parts > 1) return `Part ${progress.currentPart} of ${format.parts}`;
    if (format.seasons > 1) return `S${progress.currentSeason} of ${format.seasons}`;
    return 'Film';
  }
  if (type === 'short') return `E${progress.currentEpisode} of ${format.episodes}`;
  return 'Standalone video';
}

/** "Series / Drama · S1 E3 of 10" for the library subtitle. */
export function librarySubtitle(
  type: StudioProjectType,
  format: StudioFormatSettings,
  progress: Pick<StudioProgress, 'currentSeason' | 'currentEpisode' | 'currentPart'>,
): string {
  return `${PROJECT_TYPE_LABEL[type]} · ${progressText(type, format, progress)}`;
}

export function totalUnits(type: StudioProjectType, format: StudioFormatSettings): number {
  if (type === 'series') return format.seasons * format.episodesPerSeason;
  if (type === 'film') return format.parts * (format.seasons > 1 ? format.seasons : 1);
  if (type === 'short') return format.episodes;
  return 1;
}

export function completedUnits(type: StudioProjectType, format: StudioFormatSettings, progress: StudioProgress): number {
  if (type === 'series') return progress.completedSeasons * format.episodesPerSeason + progress.completedEpisodes;
  if (type === 'film') return progress.completedParts;
  if (type === 'short') return progress.completedEpisodes;
  return progress.completedParts > 0 ? 1 : 0;
}
