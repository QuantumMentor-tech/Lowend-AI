import { z } from 'zod';
import type { EditorTimeline } from '../../shared/editor';
import type { ScreeningEpisode } from '../../shared/screening';
import { buildEditorTimeline } from './timeline';

export const TIMELINE_CONTRACT_FORMAT = 'lowend-timeline-v1' as const;

const EditorClipSchema = z.object({
  id: z.string().min(1),
  track: z.enum(['captions', 'pictures', 'voice', 'clipAudio', 'sfx', 'music']),
  startSec: z.number().min(0),
  durationSec: z.number().positive(),
  label: z.string(),
  path: z.string().optional(),
  sceneIdx: z.number().int().nullable().optional(),
  text: z.string().optional(),
  linked: z.boolean().optional(),
  media: z.enum(['still', 'video']).optional(),
  previewUrl: z.string().optional(),
});

const CaptionWordSchema = z.object({
  text: z.string(),
  start: z.number().min(0),
  end: z.number().min(0),
});

export const EditorTimelineSchema = z.object({
  projectId: z.string().min(1),
  aspect: z.enum(['16:9', '9:16']),
  durationSec: z.number().min(0),
  clips: z.array(EditorClipSchema),
  captions: z.array(CaptionWordSchema),
});

export const TimelineContractSchema = z.object({
  format: z.literal(TIMELINE_CONTRACT_FORMAT),
  exportedAt: z.number().int().nonnegative(),
  episodeId: z.string().optional(),
  timeline: EditorTimelineSchema,
});

export function exportTimelineJson(timeline: EditorTimeline, episodeId?: string): string {
  const payload = TimelineContractSchema.parse({
    format: TIMELINE_CONTRACT_FORMAT,
    exportedAt: Date.now(),
    ...(episodeId ? { episodeId } : {}),
    timeline,
  });
  return JSON.stringify(payload, null, 2);
}

export function importTimelineJson(rawJson: string): EditorTimeline {
  const parsed = JSON.parse(rawJson);
  const contract = TimelineContractSchema.parse(parsed);
  return contract.timeline;
}

/** Build an EditorTimeline from a ScreeningEpisode's active scene takes. */
export function buildTimelineFromEpisode(episode: ScreeningEpisode): EditorTimeline {
  if (episode.timeline) return episode.timeline;
  return buildEditorTimeline(
    episode.projectId,
    episode.scenes.map((sc) => {
      const activeTake =
        sc.takes.find((t) => t.takeId === sc.activeTakeId) ?? sc.takes[sc.takes.length - 1];
      return {
        idx: sc.sceneIndex - 1,
        title: sc.title,
        text: sc.prompt,
        durationSec: activeTake?.durationSec ?? 5,
        imagePath: activeTake?.clipPath ?? null,
      };
    }),
    '16:9',
  );
}
