import type {
  DubPlan,
  EditorClip,
  EditorTimeline,
  EditorTrack,
  ShortClipCount,
  ShortsPlan,
  TimelineIssue,
} from '../../shared/editor';

export interface EditorScene {
  idx: number;
  title: string;
  text: string;
  durationSec: number;
  imagePath: string | null;
}

export function buildEditorTimeline(projectId: string, scenes: EditorScene[], aspect: '16:9' | '9:16'): EditorTimeline {
  const clips: EditorClip[] = [];
  let cursor = 0;
  for (const scene of scenes) {
    const duration = Math.max(0.6, scene.durationSec);
    clips.push({
      id: `picture-${scene.idx}`,
      track: 'pictures',
      startSec: cursor,
      durationSec: duration,
      label: scene.title || `Scene ${scene.idx + 1}`,
      path: scene.imagePath ?? undefined,
      sceneIdx: scene.idx,
      media: 'still',
    });
    clips.push({
      id: `voice-${scene.idx}`,
      track: 'voice',
      startSec: cursor,
      durationSec: duration,
      label: `Voice ${scene.idx + 1}`,
      text: scene.text,
      sceneIdx: scene.idx,
      linked: true,
    });
    clips.push({
      id: `clipAudio-${scene.idx}`,
      track: 'clipAudio',
      startSec: cursor,
      durationSec: duration,
      label: `Clip audio ${scene.idx + 1}`,
      sceneIdx: scene.idx,
    });
    cursor += duration;
  }
  return { projectId, aspect, durationSec: Math.round(cursor * 1000) / 1000, clips, captions: [] };
}

export function snapSeconds(value: number, snap: number): number {
  if (snap <= 0) return Math.max(0, Math.round(value * 1000) / 1000);
  return Math.max(0, Math.round(value / snap) * snap);
}

export function moveClip(timeline: EditorTimeline, clipId: string, startSec: number, snap: number): EditorTimeline {
  return {
    ...timeline,
    clips: timeline.clips.map((clip) =>
      clip.id === clipId ? { ...clip, startSec: snapSeconds(startSec, snap) } : clip,
    ),
  };
}

export function trimClip(
  timeline: EditorTimeline,
  clipId: string,
  durationSec: number,
  snap: number,
): EditorTimeline {
  return {
    ...timeline,
    clips: timeline.clips.map((clip) =>
      clip.id === clipId
        ? { ...clip, durationSec: Math.max(0.1, snapSeconds(durationSec, snap)) }
        : clip,
    ),
  };
}

export function checkTimeline(timeline: EditorTimeline): TimelineIssue[] {
  const issues: TimelineIssue[] = [];
  const pictures = timeline.clips
    .filter((clip) => clip.track === 'pictures')
    .sort((a, b) => a.startSec - b.startSec);
  for (let i = 0; i < pictures.length; i += 1) {
    const clip = pictures[i];
    if (!clip.path) issues.push({ id: `missing-${clip.id}`, clipId: clip.id, severity: 'warning', message: `${clip.label} has no picture.`, fix: 'remove-empty' });
    if (clip.durationSec <= 0.1) issues.push({ id: `empty-${clip.id}`, clipId: clip.id, severity: 'error', message: `${clip.label} is too short.`, fix: 'remove-empty' });
    const next = pictures[i + 1];
    if (next && clip.startSec + clip.durationSec > next.startSec + 0.01) {
      issues.push({ id: `overlap-${clip.id}`, clipId: clip.id, severity: 'error', message: `${clip.label} overlaps the next picture.`, fix: 'trim-overlap' });
    }
  }
  for (const voice of timeline.clips.filter((clip) => clip.track === 'voice')) {
    if (voice.linked === false) issues.push({ id: `unlinked-${voice.id}`, clipId: voice.id, severity: 'warning', message: `${voice.label} is not linked to a scene.`, fix: 'unlink-voice' });
  }
  for (let i = 1; i < timeline.captions.length; i += 1) {
    if (timeline.captions[i].start < timeline.captions[i - 1].start) {
      issues.push({ id: 'caption-order', severity: 'error', message: 'Captions are out of time order.', fix: 'sort-captions' });
      break;
    }
  }
  return issues;
}

export function applyFix(timeline: EditorTimeline, issue: TimelineIssue): EditorTimeline {
  if (!issue.clipId) {
    return issue.fix === 'sort-captions'
      ? { ...timeline, captions: [...timeline.captions].sort((a, b) => a.start - b.start) }
      : timeline;
  }
  if (issue.fix === 'remove-empty') {
    return { ...timeline, clips: timeline.clips.filter((clip) => clip.id !== issue.clipId) };
  }
  if (issue.fix === 'trim-overlap') {
    const pictures = timeline.clips
      .filter((clip) => clip.track === 'pictures')
      .sort((a, b) => a.startSec - b.startSec);
    const index = pictures.findIndex((clip) => clip.id === issue.clipId);
    const next = pictures[index + 1];
    if (!next) return timeline;
    return {
      ...timeline,
      clips: timeline.clips.map((clip) =>
        clip.id === issue.clipId
          ? { ...clip, durationSec: Math.max(0.1, next.startSec - clip.startSec) }
          : clip,
      ),
    };
  }
  if (issue.fix === 'unlink-voice') {
    return {
      ...timeline,
      clips: timeline.clips.map((clip) =>
        clip.id === issue.clipId ? { ...clip, linked: true } : clip,
      ),
    };
  }
  return timeline;
}

export function setVoiceLinked(
  timeline: EditorTimeline,
  clipId: string,
  linked: boolean,
): EditorTimeline {
  return {
    ...timeline,
    clips: timeline.clips.map((clip) => (clip.id === clipId ? { ...clip, linked } : clip)),
  };
}

export function clipsAt(timeline: EditorTimeline, track: EditorTrack, time: number): EditorClip[] {
  return timeline.clips.filter(
    (clip) => clip.track === track && clip.startSec <= time && clip.startSec + clip.durationSec > time,
  );
}

export function buildShortsPlan(
  title: string,
  description: string,
  hashtags: string,
  count: ShortClipCount,
): ShortsPlan {
  const tags = hashtags
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`));
  return {
    clipCount: count,
    aspect: '9:16',
    items: Array.from({ length: count }, (_, index) => ({
      index: index + 1,
      title: `${title || 'Short'} — part ${index + 1}`,
      description,
      hashtags: tags,
    })),
  };
}

export function planDubbing(
  targetLanguages: string[],
  narratorVoice: string,
  multilingualVoiceRequired: boolean,
): DubPlan {
  return {
    targetLanguages,
    narratorVoice,
    multilingualVoiceRequired,
    steps: [
      'Translate each caption/line with the LLM while preserving names and timing.',
      `Synthesise every line in ${narratorVoice || 'the narrator voice'} for ${targetLanguages.join(', ') || 'no languages'} using the multilingual voice model.`,
      'Re-time captions per language and export one SRT plus one audio track per language.',
    ],
  };
}
