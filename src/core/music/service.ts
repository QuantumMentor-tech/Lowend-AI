// Planning (chapter moods, needle drops, SFX) and the conversion of a plan into
// absolute-time cues. Everything here is pure apart from the injected library
// lookup, so the panel preview and the render job cannot disagree.
import type {
  MusicChapterPlan,
  MusicCue,
  MusicCuePlan,
  MusicBedCue,
  MusicEstimate,
  MusicMood,
  MusicPlan,
  MusicPlanInput,
  MusicSceneInput,
  MusicSettings,
  SfxCue,
} from '../../shared/music';
import { detectMood, detectSfx, sceneText } from './plan';
import { pickForMood, pickForTag, type MusicLibraryDeps } from './library';
import { loadLibrary } from './library';
import type { LibraryTrack } from '../../shared/music';

export const DEFAULT_MUSIC_SETTINGS: MusicSettings = {
  musicEnabled: true,
  source: 'library',
  mood: 'auto',
  gainDb: -20,
  sfxEnabled: true,
  sfxSource: 'library',
  sfxGainDb: -8,
  fadeSec: 1.2,
  fadeOutSec: 1.2,
  loopMode: 'loop',
  duckUnderVoice: true,
  duckStrength: 50,
  loudnessTargetLufs: -14,
};

/** Music a chapter gets when the library has nothing to offer. */
export const FALLBACK_CHAPTER_SEC = 20;

export interface PlanMusicDeps {
  library: { tracks: LibraryTrack[]; roots: string[] };
}

export interface ChapterGroup {
  chapter: string;
  sceneIdx: number;
  scenes: number[];
  text: string;
  /** Measured length of every scene in the chapter. */
  durationSec: number;
}

/** Group scenes by chapter, in scene order (chapters can repeat). */
export function groupByChapter(scenes: MusicSceneInput[]): ChapterGroup[] {
  const ordered = [...scenes].sort((a, b) => a.idx - b.idx);
  const groups: ChapterGroup[] = [];
  for (const scene of ordered) {
    const chapter = (scene.chapter ?? '').trim();
    const last = groups[groups.length - 1];
    const text = sceneText(scene);
    if (last && last.chapter === chapter) {
      last.scenes.push(scene.idx);
      last.text = [last.text, text].filter(Boolean).join(' ');
      last.durationSec += Math.max(0.1, scene.durationSec);
      continue;
    }
    groups.push({
      chapter,
      sceneIdx: scene.idx,
      scenes: [scene.idx],
      text,
      durationSec: Math.max(0.1, scene.durationSec),
    });
  }
  return groups;
}

/** Mood for a chapter: explicit setting wins, otherwise the script decides. */
export function chapterMood(group: ChapterGroup, settings: MusicSettings): { mood: MusicMood; reason: string } {
  if (settings.mood !== 'auto') return { mood: settings.mood, reason: 'Chosen in the music settings.' };
  const mood = detectMood(group.text);
  const label = group.chapter ? '"' + group.chapter + '"' : 'the opening chapter';
  return { mood, reason: 'Detected from the words in ' + label + '.' };
}

/**
 * Build the plan: one track per chapter, needle drop exactly at the chapter's
 * first scene, one SFX per scene that names a concrete sound.
 */
export function planMusic(input: MusicPlanInput, deps: PlanMusicDeps): MusicPlan {
  const settings = { ...DEFAULT_MUSIC_SETTINGS, ...input.settings };
  const warnings: string[] = [];
  const groups = groupByChapter(input.scenes);
  const chapters: MusicChapterPlan[] = [];

  groups.forEach((group, index) => {
    const { mood, reason } = chapterMood(group, settings);
    let trackId: string | null = null;
    let title = 'No music';
    let why = reason;

    if (settings.musicEnabled && (settings.source === 'library' || settings.source === 'my_files')) {
      const override = input.overrides?.[index];
      const tracks = deps.library.tracks.filter((track) => track.kind === 'music' && track.available &&
        (settings.source !== 'my_files' || track.id.startsWith('local/')));
      const chosen =
        override === undefined
          ? (settings.source === 'library' ? pickForMood(tracks, mood, index) : null)
          : (tracks.find((track) => track.id === override) ?? null);
      if (chosen) {
        trackId = chosen.id;
        title = chosen.title;
        if (override) why = reason + ' Picked by you: ' + chosen.title + '.';
        else why = reason + ' Matched "' + chosen.title + '".';
      } else {
        if (settings.source === 'my_files') why = 'Choose an imported track for this chapter.';
        else if (override !== null) {
          why = reason + ' The library has no usable music in this mood.';
          warnings.push('No royalty-free music matched mood "' + mood + '" for ' + (group.chapter || 'the opening') + '.');
        }
      }
    } else if (settings.musicEnabled && settings.source === 'local_ai') {
      why = 'Local AI music generation is unavailable.';
      if (!warnings.includes(why)) warnings.push(why);
    } else if (settings.musicEnabled && settings.source === 'cloud') {
      trackId = 'cloud/music/' + mood;
      title = 'Generated ' + mood + ' theme';
      why = reason + ' A cloud model generates the theme for this chapter.';
    }

    chapters.push({
      chapter: group.chapter,
      sceneIdx: group.sceneIdx,
      scenes: group.scenes,
      mood,
      trackId,
      title,
      reason: why,
      source: settings.source,
    });
  });

  const sfx = settings.sfxEnabled
    ? detectSfx(input.scenes, 1).map((hit) => {
        if (settings.sfxSource === 'cloud') {
          return {
            sceneIdx: hit.sceneIdx,
            trigger: hit.trigger,
            trackId: 'cloud/sfx/' + hit.tag,
            title: 'Generated "' + hit.tag + '" effect',
          };
        }
        const track = pickForTag(deps.library.tracks, hit.tag);
        if (!track) warnings.push('No sound effect for "' + hit.tag + '" in scene ' + (hit.sceneIdx + 1) + '.');
        return {
          sceneIdx: hit.sceneIdx,
          trigger: hit.trigger,
          trackId: track?.id ?? null,
          title: track?.title ?? 'No matching effect',
        };
      })
    : [];

  return {
    version: 1,
    projectId: input.projectId,
    settings,
    chapters,
    sfx,
    warnings,
  };
}

/** Load the on-disk library and plan in one call (used by IPC and the job). */
export async function planFromLibrary(
  input: MusicPlanInput,
  deps: MusicLibraryDeps,
): Promise<{ plan: MusicPlan; library: { tracks: LibraryTrack[]; roots: string[] } }> {
  const library = await loadLibrary(deps);
  return { plan: planMusic(input, { library }), library };
}

export interface CueScene {
  idx: number;
  /** Absolute start in the finished video. */
  startSec: number;
  /** Measured narration length. */
  durationSec: number;
}

function clampFade(wanted: number, duration: number): number {
  return Math.max(0, Math.min(wanted, duration / 2));
}

/**
 * Turn the stored plan into timed cues. Chapter music starts at the chapter's
 * first scene and lasts exactly until the next chapter (minus the crossfade
 * that the new bed fades in over); an SFX starts with its scene.
 */
export function planToCues(
  plan: MusicPlan,
  scenes: CueScene[],
  resolve: (trackId: string) => { path: string; durationSec: number } | null,
  totalSec: number,
): { music: MusicCue[]; sfx: MusicCue[]; warnings: string[] } {
  const settings = plan.settings;
  const warnings: string[] = [];
  const byIdx = new Map(scenes.map((scene) => [scene.idx, scene]));

  const startOf = (sceneIdx: number): number | null => {
    const scene = byIdx.get(sceneIdx);
    if (scene) return scene.startSec;
    // A preview may cut a chapter's first scene away entirely.
    return null;
  };

  const music: MusicCue[] = [];
  if (settings.musicEnabled) {
    const starts = plan.chapters
      .map((chapter) => ({ chapter, startSec: startOf(chapter.sceneIdx) }))
      .filter((entry): entry is { chapter: MusicChapterPlan; startSec: number } => entry.startSec !== null)
      .sort((a, b) => a.startSec - b.startSec);

    starts.forEach((entry, index) => {
      if (!entry.chapter.trackId) return;
      const resolved = resolve(entry.chapter.trackId);
      if (!resolved) {
        warnings.push('Music for "' + (entry.chapter.chapter || 'the opening') + '" is not on disk.');
        return;
      }
      const next = starts[index + 1];
      const end = next ? next.startSec : totalSec;
      const duration = Math.max(0.2, Math.min(end, totalSec) - entry.startSec);
      music.push({
        kind: 'music',
        path: resolved.path,
        title: entry.chapter.title,
        chapter: entry.chapter.chapter,
        sceneIdx: entry.chapter.sceneIdx,
        startSec: entry.startSec,
        durationSec: duration,
        gainDb: settings.gainDb,
        loop: true,
        fadeInSec: clampFade(settings.fadeSec, duration),
        fadeOutSec: clampFade(settings.fadeSec, duration),
        license: null,
        provider: 'library',
      });
    });
  }

  const sfx: MusicCue[] = [];
  if (settings.sfxEnabled) {
    for (const placement of plan.sfx) {
      const scene = byIdx.get(placement.sceneIdx);
      if (!scene || !placement.trackId) continue;
      const resolved = resolve(placement.trackId);
      if (!resolved) {
        warnings.push('The "' + placement.trigger + '" effect is not on disk.');
        continue;
      }
      const room = Math.max(0.1, totalSec - scene.startSec);
      const duration = Math.min(resolved.durationSec > 0 ? resolved.durationSec : 1.5, room);
      sfx.push({
        kind: 'sfx',
        path: resolved.path,
        title: placement.title,
        chapter: null,
        sceneIdx: scene.idx,
        startSec: scene.startSec,
        durationSec: duration,
        gainDb: settings.sfxGainDb,
        loop: false,
        fadeInSec: 0,
        fadeOutSec: clampFade(0.15, duration),
        license: null,
        provider: 'library',
      });
    }
  }

  // Keep cue order stable for testing and for a readable command.
  return { music, sfx, warnings };
}

/**
 * Resolve a saved plan to file paths, still anchored to scene indices. The
 * timeline builder turns those anchors into absolute seconds, so a plan survives
 * a script edit that shifts every scene by a few seconds.
 */
export function planToBedCues(
  plan: MusicPlan,
  resolve: (trackId: string) => { path: string; durationSec: number } | null,
): MusicCuePlan & { warnings: string[] } {
  const warnings: string[] = [];
  const beds: MusicBedCue[] = [];
  const mix = {
    duckUnderVoice: plan.settings.duckUnderVoice !== false,
    duckStrength: Math.max(0, Math.min(100, plan.settings.duckStrength ?? 50)),
    loudnessTargetLufs: Math.max(-30, Math.min(-5, plan.settings.loudnessTargetLufs ?? -14)),
  };


  if (plan.settings.musicEnabled) {
    for (const chapter of [...plan.chapters].sort((a, b) => a.sceneIdx - b.sceneIdx)) {
      if (!chapter.trackId) continue;
      const resolved = resolve(chapter.trackId);
      if (!resolved) {
        warnings.push('Music for "' + (chapter.chapter || 'the opening') + '" is not on disk.');
        continue;
      }
      beds.push({
        sceneIdx: chapter.sceneIdx,
        path: resolved.path,
        gainDb: chapter.volumeDb ?? plan.settings.gainDb,
        fadeInSec: chapter.fadeInSec ?? plan.settings.fadeSec,
        fadeOutSec: chapter.fadeOutSec ?? plan.settings.fadeOutSec ?? plan.settings.fadeSec,
        loop: (chapter.loopMode ?? plan.settings.loopMode ?? 'loop') === 'loop',
      });
    }
  }

  const sfx: SfxCue[] = [];
  if (plan.settings.sfxEnabled) {
    for (const placement of plan.sfx) {
      if (!placement.trackId) continue;
      if (placement.enabled === false) continue;
      const resolved = resolve(placement.trackId);
      if (!resolved) {
        warnings.push('The "' + placement.trigger + '" effect is not on disk.');
        continue;
      }
      sfx.push({
        sceneIdx: placement.sceneIdx,
        path: resolved.path,
        gainDb: placement.gainDb ?? plan.settings.sfxGainDb,
        durationSec: resolved.durationSec > 0 ? resolved.durationSec : 1.5,
        offsetSec: placement.offsetSec,
        fadeOutSec: 0.15,
      });
    }
  }


  return { beds, sfx, mix, warnings };
}


/** Chapters for the panel: text is included so the UI can explain the mood. */
export function chapterView(plan: MusicPlan, scenes: MusicSceneInput[]) {
  const groups = groupByChapter(scenes);
  return plan.chapters.map((chapter, index) => ({
    chapter: chapter.chapter,
    sceneIdx: chapter.sceneIdx,
    scenes: chapter.scenes,
    mood: chapter.mood,
    text: groups[index]?.text.slice(0, 240) ?? '',
  }));
}

export interface EstimateInput {
  plan: MusicPlan;
  /** Total video seconds (music) and effect count (sfx). */
  videoSec: number;
  estimateMusic: (seconds: number) => { amount: number; currency: string; provider: string; model: string } | null;
  estimateSfx: (count: number) => { amount: number; currency: string; provider: string; model: string } | null;
}

/** Cost shown before spending: zero for the local library. */
export function estimateMusic(input: EstimateInput): MusicEstimate {
  const { plan } = input;
  const usingMusic =
    plan.settings.musicEnabled && plan.settings.source === 'cloud';
  const usingSfx = plan.settings.sfxEnabled && plan.settings.sfxSource === 'cloud';
  const sfxCount = usingSfx ? plan.sfx.length : 0;
  const musicSeconds = usingMusic ? Math.max(1, Math.round(input.videoSec)) : 0;

  if (!usingMusic && !usingSfx) {
    return {
      musicSeconds: 0,
      sfxCount: 0,
      amount: 0,
      currency: 'USD',
      provider: null,
      model: null,
      available: plan.settings.source !== 'local_ai',
      note: plan.settings.source === 'local_ai' ? 'Local AI music generation is unavailable.' : 'Local audio files have no cost to use.',
    };
  }

  const musicQuote = usingMusic ? input.estimateMusic(musicSeconds) : null;
  const sfxQuote = usingSfx ? input.estimateSfx(sfxCount) : null;
  if ((usingMusic && !musicQuote) || (usingSfx && !sfxQuote)) {
    return {
      musicSeconds,
      sfxCount,
      amount: 0,
      currency: 'USD',
      provider: null,
      model: null,
      available: false,
      note: 'Cloud music needs a provider key; the library would be used instead.',
    };
  }

  const amount = (musicQuote?.amount ?? 0) + (sfxQuote?.amount ?? 0);
  return {
    musicSeconds,
    sfxCount,
    amount: Math.round(amount * 1e6) / 1e6,
    low: Math.round(amount * 1e6) / 1e6,
    high: Math.round(amount * 3 * 1e6) / 1e6,
    currency: musicQuote?.currency ?? sfxQuote?.currency ?? 'USD',
    provider: musicQuote?.provider ?? sfxQuote?.provider ?? null,
    model: musicQuote?.model ?? sfxQuote?.model ?? null,
    available: true,
    note:
      (musicQuote ? musicSeconds + 's of generated music' : 'No generated music') +
      ' · ' +
      (sfxQuote ? sfxCount + ' generated effect(s)' : 'library effects'),
  };
}

export type { MusicChapterPlan } from '../../shared/music';


