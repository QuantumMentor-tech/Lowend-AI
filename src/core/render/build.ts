// Glue between the stores and the pure timeline builder: reads measured scene
// audio, the planned groups and the saved pictures, then produces a Timeline.
import path from 'node:path';
import type { Timeline, TimelineLook } from '../../shared/timeline';
import type { VisualSettings } from '../../shared/visuals';
import { sceneClipSlot } from '../../shared/visuals';
import type { MusicCuePlan } from '../../shared/music';
import type { SceneAudioStore } from '../narration/store';
import { planVisuals } from '../visuals/pacing';
import type { VisualStore } from '../visuals/store';
import { motionToCamera } from '../shots/presets';
import type { SceneShot } from '../../shared/shots';
import type { TimelineOptions } from './job';
import { buildTimeline, outputSize, PREVIEW_SCENES, type TimelineGroup } from './timeline';

export type { MusicBedCue, MusicCuePlan, SfxCue } from '../../shared/music';

export interface BuildTimelineDeps {
  sceneAudio: SceneAudioStore;
  visuals: VisualStore;
  /** Resolved look for this project; absent means "no look applied". */
  look?(projectId: string): TimelineLook | null;
  /** Hand-set shot per scene (drives the camera move of its picture). */
  shots?(projectId: string): Map<number, SceneShot>;
  /** Hand-set scene length, which wins over the measured narration length. */
  durationOverride?(projectId: string, sceneIdx: number): number | null;
  /** Saved music plan, resolved to files; anchors are scene indices. */
  music?(projectId: string): MusicCuePlan;
  /** Extra caption words (karaoke timings for a rhyme). */
  words?(projectId: string): { text: string; start: number; end: number }[];
}

/** Absolute output folder for one project (preview builds get their own subfolder). */
export function renderOutputDir(base: string, projectId: string, preview: boolean): string {
  const safe = projectId.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'project';
  return path.join(base, safe, preview ? 'preview' : 'final');
}

/** Scenes covered by a build, with their measured narration durations. */
export function coveredScenes(
  deps: BuildTimelineDeps,
  options: TimelineOptions,
): { idx: number; durationSec: number }[] {
  const limit = options.limit ?? (options.preview ? PREVIEW_SCENES : null);
  const ordered = [...options.scenes].sort((a, b) => a.idx - b.idx);
  const scenes = limit && limit > 0 ? ordered.slice(0, limit) : ordered;
  const audio = new Map(deps.sceneAudio.list(options.projectId).map((info) => [info.sceneIdx, info]));
  const placeholders = new Set(options.placeholderScenes ?? []);
  return scenes.map((scene) => {
    // A hand-set length is an explicit instruction: it wins over the measurement.
    const override = deps.durationOverride?.(options.projectId, scene.idx) ?? null;
    if (override !== null && override > 0) return { idx: scene.idx, durationSec: override };
    // A placeholder scene has no narration of its own, even if an older take is
    // still in the store from a previous build.
    if (placeholders.has(scene.idx)) return { idx: scene.idx, durationSec: 2.5 };
    const measured = audio.get(scene.idx);
    return { idx: scene.idx, durationSec: measured && measured.durationSec > 0 ? measured.durationSec : 2.5 };
  });
}

/** One picture per planned group, taken from what the visuals job saved. */
export function plannedGroups(
  deps: BuildTimelineDeps,
  options: TimelineOptions,
): { plan: ReturnType<typeof planVisuals>; groups: TimelineGroup[] } {
  const scenes = coveredScenes(deps, options);
  const plan = planVisuals(
    options.scenes
      .filter((scene) => scenes.some((covered) => covered.idx === scene.idx))
      .map((scene) => ({
        idx: scene.idx,
        chapter: scene.chapter,
        narration: scene.narration,
        imgPrompt: scene.imgPrompt,
        characterNames: scene.characterNames,
        placeName: scene.placeName,
      })),
    options.visual,
  );

  const shots = deps.shots?.(options.projectId);
  const placeholders = new Set(options.placeholderScenes ?? []);
  const placeholderPath = options.placeholderPath ?? null;
  const groups: TimelineGroup[] = [];
  for (const group of plan.groups) {
    const asset = deps.visuals.get(options.projectId, group.index);
    const groupScenes = group.scenes.map((scene) => scene.idx);
    const normal = groupScenes.filter((idx) => {
      if (placeholders.has(idx)) return false;
      const clip = deps.visuals.get(options.projectId, sceneClipSlot(idx));
      if (!clip?.path) return true;
      groups.push({ sceneIdx: idx, scenes: [idx], path: clip.path, media: 'video', camera: 'none' });
      return false;
    });
    const held = groupScenes.filter((idx) => placeholders.has(idx));
    const anchorIdx = normal[0] ?? group.scenes[0]?.idx ?? 0;
    // A directed shot decides the camera move; without one the mood does.
    const shot = shots?.get(anchorIdx);
    if (asset?.path && normal.length > 0) {
      const media: TimelineGroup['media'] = /\.(mp4|mov|webm|mkv|m4v)$/i.test(asset.path) ? 'video' : 'still';
      groups.push({
        sceneIdx: anchorIdx,
        scenes: normal,
        path: asset.path,
        media,
        camera: shot ? motionToCamera(shot.motion) : (group.scenes[0]?.camera ?? 'none'),
      });
    }
    // Scenes the user accepted as placeholders get the neutral still, even when
    // they share a planned group with scenes that did render.
    if (held.length > 0) {
      groups.push({
        sceneIdx: held[0],
        scenes: held,
        path: placeholderPath ?? asset?.path ?? '',
        media: 'still',
        camera: 'none',
      });
    }
  }
  const usable = groups.filter((group) => Boolean(group.path));

  // Every picture failed (or none was ever rendered): hold the neutral
  // placeholder over the whole build instead of refusing to render.
  if (usable.length === 0 && placeholderPath) {
    usable.push({
      sceneIdx: scenes[0]?.idx ?? 0,
      scenes: scenes.map((scene) => scene.idx),
      path: placeholderPath,
      media: 'still',
      camera: 'none',
    });
  }
  return { plan, groups: usable };
}

/**
 * Place the music plan on the real timeline. A chapter's bed starts on its first
 * covered scene; a bed anchored to a scene that a preview dropped is skipped, so
 * a preview never plays music for a scene it does not show.
 */
export function placeMusic(
  cues: MusicCuePlan,
  scenes: { idx: number; durationSec: number }[],
  durationSec: number,
): {
  music: {
    path: string;
    gainDb: number;
    startSec: number;
    durationSec: number;
    fadeInSec: number;
    fadeOutSec: number;
    loop: boolean;
  }[];
  sfx: { path: string; startSec: number; durationSec: number; gainDb: number; fadeOutSec: number }[];
} {
  const starts = new Map<number, number>();
  let cursor = 0;
  for (const scene of scenes) {
    starts.set(scene.idx, cursor);
    cursor += Math.max(0.6, scene.durationSec);
  }

  const beds: {
    path: string;
    gainDb: number;
    startSec: number;
    durationSec: number;
    fadeInSec: number;
    fadeOutSec: number;
    loop: boolean;
  }[] = [];
  const orderedBeds = [...cues.beds]
    .filter((bed) => Boolean(bed.path))
    .sort((a, b) => (a.sceneIdx ?? 0) - (b.sceneIdx ?? 0));
  for (const [index, bed] of orderedBeds.entries()) {
    const start = bed.sceneIdx === null ? 0 : (starts.get(bed.sceneIdx) ?? null);
    if (start === null) continue;
    // Each bed runs until the next one starts, so chapters never overlap.
    let end = durationSec;
    for (let next = index + 1; next < orderedBeds.length; next++) {
      const nextStart = orderedBeds[next].sceneIdx === null ? 0 : starts.get(orderedBeds[next].sceneIdx ?? -1);
      if (typeof nextStart === 'number' && nextStart > start) {
        end = nextStart;
        break;
      }
    }
    const span = Math.max(0.2, Math.min(end, durationSec) - start);
    // A fade can never be longer than half the bed, or the two fades overlap.
    const fadeCap = span / 2;
    beds.push({
      path: bed.path,
      gainDb: bed.gainDb,
      startSec: Math.round(start * 1000) / 1000,
      durationSec: Math.round(span * 1000) / 1000,
      fadeInSec: Math.round(Math.max(0, Math.min(bed.fadeInSec ?? 0, fadeCap)) * 1000) / 1000,
      fadeOutSec: Math.round(Math.max(0, Math.min(bed.fadeOutSec ?? 0, fadeCap)) * 1000) / 1000,
      loop: bed.loop !== false,
    });
  }

  const sfx: { path: string; startSec: number; durationSec: number; gainDb: number; fadeOutSec: number }[] = [];
  for (const cue of cues.sfx) {
    if (!cue.path) continue;
    const start = starts.get(cue.sceneIdx);
    if (start === undefined) continue;
    const offset = Math.max(0, cue.offsetSec ?? 0);
    const at = start + offset;
    if (at >= durationSec) continue;
    const length = Math.max(0.05, Math.min(cue.durationSec, durationSec - at));
    sfx.push({
      path: cue.path,
      startSec: Math.round(at * 1000) / 1000,
      durationSec: Math.round(length * 1000) / 1000,
      gainDb: cue.gainDb,
      fadeOutSec: Math.round(Math.max(0, Math.min(cue.fadeOutSec ?? 0.15, length)) * 1000) / 1000,
    });
  }

  return { music: beds, sfx };
}

/** Assembled timeline for a build or preview. */
export function buildProjectTimeline(deps: BuildTimelineDeps, options: TimelineOptions): Timeline {
  const scenes = coveredScenes(deps, options);
  const { groups } = plannedGroups(deps, options);
  const audio = new Map(deps.sceneAudio.list(options.projectId).map((info) => [info.sceneIdx, info]));
  const placeholders = new Set(options.placeholderScenes ?? []);
  const voice = scenes
    .filter((scene) => !placeholders.has(scene.idx))
    .map((scene) => {
      const info = audio.get(scene.idx);
      return info?.scenePath ? { sceneIdx: scene.idx, path: info.scenePath, durationSec: info.durationSec } : null;
    })
    .filter((clip): clip is { sceneIdx: number; path: string; durationSec: number } => clip !== null);

  const durationSec = scenes.reduce((sum, scene) => sum + Math.max(0.6, scene.durationSec), 0);
  const cuePlan = deps.music ? deps.music(options.projectId) : null;
  const placed = cuePlan ? placeMusic(cuePlan, scenes, durationSec) : { music: [], sfx: [] };
  // The karaoke plan (a rhyme) supplies its own word timings; otherwise the
  // measured whisper words are used.
  const words = deps.words?.(options.projectId) ?? deps.sceneAudio.getCaptionWords(options.projectId);

  return buildTimeline({
    projectId: options.projectId,
    width: options.width,
    height: options.height,
    fps: options.fps,
    aspect: options.visual.aspect === '9:16' ? '9:16' : '16:9',
    crossfadeSec: options.crossfadeSec,
    burnCaptions: options.burnCaptions,
    outputDir: options.outputDir,
    scenes,
    groups,
    voice,
    music: placed.music,
    sfx: placed.sfx,
    words,
    look: options.look !== undefined ? options.look : (deps.look?.(options.projectId) ?? null),
    mix: cuePlan?.mix ?? null,
    limit: options.limit,
  });
}

/** Preview build size for an aspect (smaller, so a preview is quick). */
export function previewSize(visual: VisualSettings): { width: number; height: number } {
  return outputSize(visual.aspect === '9:16' ? '9:16' : '16:9', true);
}
