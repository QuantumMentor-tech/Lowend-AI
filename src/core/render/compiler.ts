// Compiles a declarative timeline into one FFmpeg command.
// Everything here is pure string building: no process is started, so the whole
// command is unit-testable without an FFmpeg binary.
import type { CameraMove } from '../../shared/visuals';
import type { AudioClip, PictureClip, Timeline } from '../../shared/timeline';
import { cameraFilter } from '../visuals/camera';
import { gradeFilter } from '../look/grade';
import {
  clampWatermark,
  effectsFilter,
  escapeDrawText,
  fillMargin,
  logoOverlayFilters,
  toFfmpegColor,
  watermarkLayout,
  watermarkMarginPx,
} from '../look/effects';
import type { EncoderChoice } from './encoders';

export interface CompiledRender {
  args: string[];
  filterGraph: string;
  command: string;
  durationSec: number;
  /** True when a mixed audio track is mapped (voice/music/sfx present). */
  hasAudio: boolean;
  /** Working directory for the process (the output folder). */
  cwd: string;
}

/** Audio bus format: every input is forced to the same layout so mixing works. */
const AUDIO_FORMAT = 'aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';

/**
 * Only the file name is used inside the filter graph. FFmpeg runs with the
 * output folder as its working directory, which keeps Windows drive letters and
 * backslashes out of the escaping rules entirely.
 */
function filterFileName(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return file
    .slice(index + 1)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/:/g, '\\:');
}

/** Folder that holds the output file: the working directory for FFmpeg. */
function outputDirOf(file: string): string {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return index > 0 ? file.slice(0, index) : '.';
}

/**
 * A path already relative to the working directory (`fonts/x.ttf`), escaped for
 * a filter option. Unlike `filterFileName` it keeps the folder part.
 */
function filterRelativePath(file: string): string {
  return file.replace(/\\/g, '/').replace(/^\.\//, '').replace(/'/g, "\\'").replace(/:/g, '\\:');
}

/**
 * `fontsdir` for a staged font file. The file already lives under the working
 * directory (`fonts/<name>`), so its folder is used as-is.
 */
function fontFolderOf(file: string): string | null {
  const normalised = file.replace(/\\/g, '/');
  const index = normalised.lastIndexOf('/');
  return index > 0 ? normalised.slice(0, index) : null;
}

function quote(arg: string): string {
  return /\s|"/.test(arg) ? '"' + arg.replace(/"/g, '\\"') + '"' : arg;
}

function fixed(value: number): string {
  return Math.max(0, value).toFixed(3);
}

function audioDelay(clip: { startSec: number }): string {
  const ms = Math.max(0, Math.round(clip.startSec * 1000));
  return 'adelay=' + ms + '|' + ms + ':all=1';
}

function gainFilter(clip: AudioClip): string {
  return clip.gainDb ? ',volume=' + clip.gainDb.toFixed(1) + 'dB' : '';
}

/**
 * Fades are applied while the clip is still at time zero (before `adelay`), so
 * the fade-in lands on the clip's first sample however late it starts.
 */
function fadeFilter(clip: AudioClip): string {
  const duration = Math.max(0.01, clip.durationSec);
  const fadeIn = Math.max(0, Math.min(clip.fadeInSec ?? 0, duration));
  const fadeOut = Math.max(0, Math.min(clip.fadeOutSec ?? 0, duration));
  let chain = '';
  if (fadeIn > 0) chain += ',afade=t=in:st=0:d=' + fixed(fadeIn);
  if (fadeOut > 0) chain += ',afade=t=out:st=' + fixed(Math.max(0, duration - fadeOut)) + ':d=' + fixed(fadeOut);
  return chain;
}

/** Build the FFmpeg arguments for a timeline. Pure: no process is started here. */
export function compileTimeline(timeline: Timeline, encoder: EncoderChoice): CompiledRender {
  // yuv420p / H.264 encoders require width and height to be divisible by 2.
  const width = Math.max(2, Math.floor(timeline.width / 2) * 2);
  const height = Math.max(2, Math.floor(timeline.height / 2) * 2);
  const { fps } = timeline;
  const duration = Math.max(0.1, timeline.durationSec);
  const args: string[] = ['-y', '-hide_banner', '-nostdin'];
  const filters: string[] = [];
  const map: string[] = [];
  let inputIndex = 0;

  // ----- pictures -----
  const pictureLabels: string[] = [];
  for (const clip of timeline.tracks.pictures) {
    const seconds = fixed(clip.durationSec);
    if (clip.media === 'still') {
      args.push('-loop', '1', '-framerate', String(fps), '-t', seconds, '-i', clip.path);
    } else {
      args.push('-stream_loop', '-1', '-t', seconds, '-i', clip.path);
    }
    const label = 'v' + pictureLabels.length;
    const fit =
      'scale=' +
      width +
      ':' +
      height +
      ':force_original_aspect_ratio=increase,crop=' +
      width +
      ':' +
      height +
      ',setsar=1,fps=' +
      fps +
      ',format=yuv420p';
    const camera = clip.media === 'still'
      ? cameraFilter(clip.camera as CameraMove, { width, height, fps, durationSec: clip.durationSec }) : '';
    const chain = [fit, camera, 'trim=duration=' + seconds, 'setpts=PTS-STARTPTS'].filter(Boolean).join(',');
    filters.push('[' + inputIndex + ':v]' + chain + '[' + label + ']');
    pictureLabels.push(label);
    inputIndex += 1;
  }

  if (pictureLabels.length === 0) {
    throw new Error('The timeline has no pictures to render');
  }

  // Chain crossfades. Offsets are tracked incrementally so the picture chain
  // cannot drift if a caller supplies slightly different clip durations:
  // each xfade overlaps the tail of everything before it.
  let videoLabel = pictureLabels[0];
  let accumulated = Math.max(0.1, timeline.tracks.pictures[0].durationSec);
  for (let i = 1; i < pictureLabels.length; i++) {
    const clip: PictureClip = timeline.tracks.pictures[i];
    const previous: PictureClip = timeline.tracks.pictures[i - 1];
    const fade = Math.max(0, Math.min(clip.transitionSec, clip.durationSec / 2, previous.durationSec / 2));
    const nextLabel = 'x' + i;
    if (fade > 0) {
      const offset = Math.max(0, accumulated - fade);
      filters.push(
        '[' +
          videoLabel +
          '][' +
          pictureLabels[i] +
          ']xfade=transition=fade:duration=' +
          fixed(fade) +
          ':offset=' +
          fixed(offset) +
          '[' +
          nextLabel +
          ']',
      );
      accumulated = offset + Math.max(0.1, clip.durationSec);
    } else {
      filters.push('[' + videoLabel + '][' + pictureLabels[i] + ']concat=n=2:v=1:a=0[' + nextLabel + ']');
      accumulated += Math.max(0.1, clip.durationSec);
    }
    videoLabel = nextLabel;
  }

  // ----- voice -----
  const voiceLabels: string[] = [];
  for (const clip of timeline.tracks.voice) {
    args.push('-i', clip.path);
    const label = 'vo' + voiceLabels.length;
    filters.push(
      '[' +
        inputIndex +
        ':a]' +
        AUDIO_FORMAT +
        ',' +
        audioDelay(clip) +
        gainFilter(clip) +
        ',asetpts=PTS-STARTPTS[' +
        label +
        ']',
    );
    voiceLabels.push(label);
    inputIndex += 1;
  }

  // ----- music -----
  const musicLabels: string[] = [];
  for (const clip of timeline.tracks.music) {
    if (clip.loop) args.push('-stream_loop', '-1');
    args.push('-t', fixed(clip.durationSec), '-i', clip.path);
    const label = 'mu' + musicLabels.length;
    filters.push(
      '[' +
        inputIndex +
        ':a]' +
        AUDIO_FORMAT +
        ',atrim=0:' +
        fixed(clip.durationSec) +
        ',asetpts=PTS-STARTPTS' +
        fadeFilter(clip) +
        ',' +
        audioDelay(clip) +
        gainFilter(clip) +
        '[' +
        label +
        ']',
    );
    musicLabels.push(label);
    inputIndex += 1;
  }

  // ----- sfx -----
  const sfxLabels: string[] = [];
  for (const clip of timeline.tracks.sfx) {
    args.push('-i', clip.path);
    const label = 'sf' + sfxLabels.length;
    filters.push(
      '[' +
        inputIndex +
        ':a]' +
        AUDIO_FORMAT +
        ',atrim=0:' +
        fixed(clip.durationSec) +
        ',asetpts=PTS-STARTPTS' +
        fadeFilter(clip) +
        ',' +
        audioDelay(clip) +
        gainFilter(clip) +
        '[' +
        label +
        ']',
    );
    sfxLabels.push(label);
    inputIndex += 1;
  }

  let voiceBus: string | null = null;
  if (voiceLabels.length === 1) {
    voiceBus = 'voice';
    filters.push('[' + voiceLabels[0] + ']anull[' + voiceBus + ']');
  } else if (voiceLabels.length > 1) {
    voiceBus = 'voice';
    filters.push(
      voiceLabels.map((label) => '[' + label + ']').join('') +
        'amix=inputs=' +
        voiceLabels.length +
        ':duration=longest:normalize=0[' +
        voiceBus +
        ']',
    );
  }

  // Music bed, ducked under the voice with a sidechain compressor unless the
  // plan turned ducking off. The strength scales the threshold and ratio.
  const mix = timeline.mix;
  const ducking = mix ? mix.duckUnderVoice : true;
  const duckStrength = Math.max(0, Math.min(100, mix?.duckStrength ?? 50));
  const loudness = Math.max(-30, Math.min(-5, mix?.loudnessTargetLufs ?? -16));

  let musicOut: string | null = null;
  if (musicLabels.length > 0) {
    let musicBus = musicLabels[0];
    if (musicLabels.length > 1) {
      musicBus = 'music';
      filters.push(
        musicLabels.map((label) => '[' + label + ']').join('') +
          'amix=inputs=' +
          musicLabels.length +
          ':duration=longest:normalize=0[music]',
      );
    }
    if (voiceBus && ducking) {
      const threshold = (0.01 + (duckStrength / 100) * 0.06).toFixed(3);
      const ratio = (2 + (duckStrength / 100) * 10).toFixed(1);
      filters.push(
        '[' +
          musicBus +
          '][' +
          voiceBus +
          ']sidechaincompress=threshold=' +
          threshold +
          ':ratio=' +
          ratio +
          ':attack=5:release=250[musicduck]',
      );
      musicOut = 'musicduck';
    } else {
      musicOut = musicBus;
    }
  }

  const mixInputs: string[] = [];
  if (voiceBus) mixInputs.push('[' + voiceBus + ']');
  if (musicOut) mixInputs.push('[' + musicOut + ']');
  for (const label of sfxLabels) mixInputs.push('[' + label + ']');

  let hasAudio = false;
  if (mixInputs.length > 0) {
    hasAudio = true;
    if (mixInputs.length === 1) filters.push(mixInputs[0] + 'anull[aout]');
    else filters.push(mixInputs.join('') + 'amix=inputs=' + mixInputs.length + ':duration=longest:normalize=0[aout]');
    // Pad so the mix always covers the video, then normalise to the plan's LUFS.
    filters.push(
      '[aout]apad,atrim=0:' +
        fixed(duration) +
        ',asetpts=PTS-STARTPTS,' +
        AUDIO_FORMAT +
        ',loudnorm=I=' +
        loudness.toFixed(1) +
        ':TP=-1.5:LRA=11[aoutnorm]',
    );
    map.push('-map', '[aoutnorm]');
  }

  // ----- video output -----
  const look = timeline.look ?? null;
  const grade = look ? gradeFilter(look.grade) : '';
  const effects = look ? effectsFilter(look.effects, { width, height }) : '';

  let videoOut = '[' + videoLabel + ']trim=0:' + fixed(duration) + ',setpts=PTS-STARTPTS';
  if (grade) videoOut += ',' + grade;
  if (effects) videoOut += ',' + effects;

  // Styled captions come from the .ass file next to the output; the plain SRT is
  // still written for users who want to upload subtitles separately.
  if (timeline.output.burnCaptions && timeline.tracks.captions.length > 0) {
    if (look?.captions.enabled) {
      // The font is staged into the output folder, so `fontsdir` stays relative:
      // a Windows drive letter never reaches the escaping rules.
      const fontsDir = look.captionFontFile ? fontFolderOf(look.captionFontFile) : null;
      videoOut +=
        ",subtitles='" +
        filterFileName(timeline.output.assPath) +
        "'" +
        (fontsDir ? ":fontsdir='" + filterRelativePath(fontsDir) + "'" : '');
    } else {
      videoOut +=
        ",subtitles='" +
        filterFileName(timeline.output.srtPath) +
        "':force_style='Fontsize=22,Outline=1,Shadow=0,MarginV=38'";
    }
  }

  // Watermark last, so the grade and grain never touch it.
  const watermark = look ? clampWatermark(look.watermark) : null;
  const logoMode = Boolean(watermark && watermark.kind === 'logo' && look?.logoPath);

  if (logoMode) {
    videoOut += '[look]';
    filters.push(videoOut);
    if (watermark && look?.logoPath) {
      args.push('-loop', '1', '-i', look.logoPath);
      const logoFilters = logoOverlayFilters({
        baseLabel: 'look',
        inputIndex,
        width,
        look: watermark,
        outLabel: 'wmlogo',
      });
      filters.push(...logoFilters);
      filters.push('[wmlogo]format=yuv420p[vout]');
      inputIndex += 1;
    }
  } else {
    if (watermark && watermark.kind === 'text') {
      const fontSize = Math.max(8, Math.round((watermark.sizePct / 100) * width));
      const margin = watermarkMarginPx(watermark.marginPct, width);
      const layout = watermarkLayout(watermark.position);
      const fontFile = look?.watermarkFontFile;
      const font = fontFile
        ? "fontfile='" + filterRelativePath(fontFile) + "'"
        : "font='" + watermark.font.replace(/'/g, '') + "'";
      videoOut +=
        ",drawtext=text='" +
        escapeDrawText(watermark.text) +
        "':" +
        font +
        ':fontsize=' +
        fontSize +
        ':fontcolor=' +
        toFfmpegColor(watermark.color, watermark.opacity) +
        ':x=' +
        fillMargin(layout.x, margin) +
        ':y=' +
        fillMargin(layout.y, margin);
    }
    videoOut += ',format=yuv420p[vout]';
    filters.push(videoOut);
  }
  map.unshift('-map', '[vout]');

  const filterGraph = filters.join(';');
  args.push('-filter_complex', filterGraph);
  args.push(...map);
  args.push('-c:v', encoder.name, ...encoder.args, '-pix_fmt', 'yuv420p', '-r', String(fps));
  if (hasAudio) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
  args.push(
    '-t',
    fixed(duration),
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    timeline.output.mp4Path,
  );

  return {
    args,
    filterGraph,
    command: ['ffmpeg', ...args].map(quote).join(' '),
    durationSec: duration,
    hasAudio,
    cwd: outputDirOf(timeline.output.mp4Path),
  };
}

export interface CompiledAudioPreview {
  args: string[];
  filterGraph: string;
  command: string;
  durationSec: number;
  cwd: string;
}

/**
 * Compile only the audio half of a timeline to a short MP3, so the music panel
 * can play the real mix (fades, ducking, loudness) without rendering video.
 * Fades and ducking come from the same clips the full render uses.
 */
export function compileAudioPreview(
  timeline: Timeline,
  outputPath: string,
  limitSec: number,
): CompiledAudioPreview {
  const duration = Math.max(0.1, Math.min(limitSec, timeline.durationSec));
  const args: string[] = ['-y', '-hide_banner', '-nostdin'];
  const filters: string[] = [];
  let inputIndex = 0;

  const voiceLabels: string[] = [];
  for (const clip of timeline.tracks.voice) {
    if (clip.startSec >= duration) continue;
    args.push('-i', clip.path);
    const label = 'vo' + voiceLabels.length;
    filters.push(
      '[' +
        inputIndex +
        ':a]' +
        AUDIO_FORMAT +
        ',' +
        audioDelay(clip) +
        gainFilter(clip) +
        ',asetpts=PTS-STARTPTS[' +
        label +
        ']',
    );
    voiceLabels.push(label);
    inputIndex += 1;
  }

  const musicLabels: string[] = [];
  for (const clip of timeline.tracks.music) {
    if (clip.startSec >= duration) continue;
    if (clip.loop) args.push('-stream_loop', '-1');
    args.push('-t', fixed(Math.min(clip.durationSec, duration)), '-i', clip.path);
    const label = 'mu' + musicLabels.length;
    filters.push(
      '[' +
        inputIndex +
        ':a]' +
        AUDIO_FORMAT +
        ',atrim=0:' +
        fixed(Math.min(clip.durationSec, duration)) +
        ',asetpts=PTS-STARTPTS' +
        fadeFilter(clip) +
        ',' +
        audioDelay(clip) +
        gainFilter(clip) +
        '[' +
        label +
        ']',
    );
    musicLabels.push(label);
    inputIndex += 1;
  }

  const sfxLabels: string[] = [];
  for (const clip of timeline.tracks.sfx) {
    if (clip.startSec >= duration) continue;
    args.push('-i', clip.path);
    const label = 'sf' + sfxLabels.length;
    filters.push(
      '[' +
        inputIndex +
        ':a]' +
        AUDIO_FORMAT +
        ',atrim=0:' +
        fixed(clip.durationSec) +
        ',asetpts=PTS-STARTPTS' +
        fadeFilter(clip) +
        ',' +
        audioDelay(clip) +
        gainFilter(clip) +
        '[' +
        label +
        ']',
    );
    sfxLabels.push(label);
    inputIndex += 1;
  }

  let voiceBus: string | null = null;
  if (voiceLabels.length === 1) {
    voiceBus = 'voice';
    filters.push('[' + voiceLabels[0] + ']anull[' + voiceBus + ']');
  } else if (voiceLabels.length > 1) {
    voiceBus = 'voice';
    filters.push(
      voiceLabels.map((label) => '[' + label + ']').join('') +
        'amix=inputs=' +
        voiceLabels.length +
        ':duration=longest:normalize=0[' +
        voiceBus +
        ']',
    );
  }

  const mix = timeline.mix;
  const ducking = mix ? mix.duckUnderVoice : true;
  const duckStrength = Math.max(0, Math.min(100, mix?.duckStrength ?? 50));
  const loudness = Math.max(-30, Math.min(-5, mix?.loudnessTargetLufs ?? -16));

  let musicOut: string | null = null;
  if (musicLabels.length > 0) {
    if (musicLabels.length > 1) {
      musicOut = 'music';
      filters.push(
        musicLabels.map((label) => '[' + label + ']').join('') +
          'amix=inputs=' +
          musicLabels.length +
          ':duration=longest:normalize=0[music]',
      );
    } else {
      musicOut = musicLabels[0];
    }
    if (voiceBus && ducking) {
      const threshold = (0.01 + (duckStrength / 100) * 0.06).toFixed(3);
      const ratio = (2 + (duckStrength / 100) * 10).toFixed(1);
      filters.push(
        '[' +
          musicOut +
          '][' +
          voiceBus +
          ']sidechaincompress=threshold=' +
          threshold +
          ':ratio=' +
          ratio +
          ':attack=5:release=250[musicduck]',
      );
      musicOut = 'musicduck';
    }
  }

  const mixInputs: string[] = [];
  if (voiceBus) mixInputs.push('[' + voiceBus + ']');
  if (musicOut) mixInputs.push('[' + musicOut + ']');
  for (const label of sfxLabels) mixInputs.push('[' + label + ']');
  if (mixInputs.length === 0) throw new Error('This plan has no audio to preview.');

  if (mixInputs.length === 1) filters.push(mixInputs[0] + 'anull[aout]');
  else filters.push(mixInputs.join('') + 'amix=inputs=' + mixInputs.length + ':duration=longest:normalize=0[aout]');
  filters.push(
    '[aout]apad,atrim=0:' +
      fixed(duration) +
      ',asetpts=PTS-STARTPTS,' +
      AUDIO_FORMAT +
      ',loudnorm=I=' +
      loudness.toFixed(1) +
      ':TP=-1.5:LRA=11[aoutnorm]',
  );

  const filterGraph = filters.join(';');
  args.push('-filter_complex', filterGraph, '-map', '[aoutnorm]');
  args.push('-c:a', 'libmp3lame', '-b:a', '160k', '-t', fixed(duration), outputPath);

  return {
    args,
    filterGraph,
    command: ['ffmpeg', ...args].map(quote).join(' '),
    durationSec: duration,
    cwd: outputDirOf(outputPath),
  };
}
