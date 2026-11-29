// Shared glue: turn a format plan into ordinary scenes, so the rhyme, the doodle
// and the trailer all flow through the pipeline that already exists.
import type { Scene } from '../../../core/script';
import type { FormatScene } from '../../../core/formats/service';

/** Scenes as the storyboard expects them, with no cast or places attached. */
export function formatScenes(plan: FormatScene[]): Scene[] {
  return plan.map((entry, index) => ({
    idx: index,
    chapter: entry.chapter,
    narration: entry.narration,
    imgPrompt: entry.imgPrompt,
    placeId: null,
    characterIds: [],
    dialogue: [],
    estDurationSec: Math.round(Math.max(0.4, entry.durationSec) * 10) / 10,
    startLine: 0,
    endLine: 0,
  }));
}
