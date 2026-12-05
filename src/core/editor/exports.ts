import type { EditorTimeline } from '../../shared/editor';
import { buildSrt, groupWordsIntoCues } from '../audio/srt';

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function frames(seconds: number, fps = 30): number {
  return Math.max(0, Math.round(seconds * fps));
}

function timecode(seconds: number, fps = 30): string {
  const total = frames(seconds, fps);
  const f = total % fps;
  const s = Math.floor(total / fps) % 60;
  const m = Math.floor(total / fps / 60) % 60;
  const h = Math.floor(total / fps / 3600);
  return [h, m, s, f].map((n) => String(n).padStart(2, '0')).join(':');
}

/** SRT from the editor caption track. */
export function buildEditorSrt(timeline: EditorTimeline): string {
  const cues = groupWordsIntoCues(timeline.captions);
  return cues.length ? buildSrt(cues) : '\n';
}

/**
 * FCPXML 1.9 interchange for Final Cut Pro and Resolve.
 * Picture clips are video assets; voice/music/SFX are audio-only assets.
 */
export function buildFcpXml(timeline: EditorTimeline, title = 'Lowend Timeline'): string {
  const assets = timeline.clips
    .filter((clip) => clip.track === 'pictures' || clip.track === 'voice' || clip.track === 'clipAudio' || clip.track === 'music' || clip.track === 'sfx')
    .map((clip, index) => {
      const isPicture = clip.track === 'pictures';
      const id = `r${index + 1}`;
      const duration = frames(clip.durationSec);
      return {
        clip,
        id,
        xml: isPicture
          ? `    <asset id="${id}" name="${esc(clip.label)}" start="0s" duration="${clip.durationSec}s" hasVideo="1" format="rFormat1"><media-rep kind="original-media" src="${esc(clip.path ?? 'missing.png')}"/></asset>`
          : `    <asset id="${id}" name="${esc(clip.label)}" start="0s" duration="${clip.durationSec}s" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"><media-rep kind="original-media" src="${esc(clip.path ?? 'missing.wav')}"/></asset>`,
        duration,
      };
    });
  const spine = assets
    .map(({ clip, id }) =>
      clip.track === 'pictures'
        ? `        <asset-clip ref="${id}" offset="${clip.startSec}s" duration="${clip.durationSec}s" name="${esc(clip.label)}"/>`
        : `        <asset-clip ref="${id}" lane="${clip.track === 'voice' || clip.track === 'clipAudio' ? 1 : clip.track === 'music' ? -1 : -2}" offset="${clip.startSec}s" duration="${clip.durationSec}s" name="${esc(clip.label)}"/>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="rFormat1" name="FFVideoFormat1080p30" frameDuration="1/30s" width="${timeline.aspect === '9:16' ? 1080 : 1920}" height="${timeline.aspect === '9:16' ? 1920 : 1080}"/>
${assets.map((asset) => asset.xml).join('\n')}
  </resources>
  <library>
    <event name="Lowend">
      <project name="${esc(title)}">
        <sequence format="rFormat1" duration="${timeline.durationSec}s" tcStart="0s">
          <spine>
${spine}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

/** Premiere Pro xmeml v4 import file. */
export function buildPremiereXml(timeline: EditorTimeline, title = 'Lowend Timeline'): string {
  const pictures = timeline.clips.filter((clip) => clip.track === 'pictures');
  const audio = timeline.clips.filter((clip) => clip.track !== 'pictures' && clip.track !== 'captions');
  const videoItems = pictures
    .map(
      (clip, index) => `          <clipitem id="clipitem-${index + 1}">
            <name>${esc(clip.label)}</name>
            <duration>${frames(clip.durationSec)}</duration>
            <start>${frames(clip.startSec)}</start>
            <end>${frames(clip.startSec + clip.durationSec)}</end>
            <in>0</in>
            <out>${frames(clip.durationSec)}</out>
            <file id="file-${index + 1}"><name>${esc(clip.path ?? clip.label)}</name><pathurl>${esc(clip.path ?? '')}</pathurl></file>
          </clipitem>`,
    )
    .join('\n');
  const audioItems = audio
    .map(
      (clip, index) => `          <clipitem id="audio-${index + 1}">
            <name>${esc(clip.label)}</name>
            <duration>${frames(clip.durationSec)}</duration>
            <start>${frames(clip.startSec)}</start>
            <end>${frames(clip.startSec + clip.durationSec)}</end>
            <in>0</in>
            <out>${frames(clip.durationSec)}</out>
            <file id="audiofile-${index + 1}"><name>${esc(clip.path ?? clip.label)}</name><pathurl>${esc(clip.path ?? '')}</pathurl></file>
          </clipitem>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="sequence-1">
    <name>${esc(title)}</name>
    <duration>${frames(timeline.durationSec)}</duration>
    <rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate>
    <media>
      <video><format><samplecharacteristics><width>${timeline.aspect === '9:16' ? 1080 : 1920}</width><height>${timeline.aspect === '9:16' ? 1920 : 1080}</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>
        <track>
${videoItems}
        </track>
      </video>
      <audio><format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>
        <track>
${audioItems}
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>
`;
}

/** CMX 3600 EDL for simple picture cuts. */
export function buildEdl(timeline: EditorTimeline, title = 'LOWEND'): string {
  const pictures = timeline.clips.filter((clip) => clip.track === 'pictures');
  const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];
  pictures.forEach((clip, index) => {
    const inTc = timecode(clip.startSec);
    const outTc = timecode(clip.startSec + clip.durationSec);
    lines.push(
      `${String(index + 1).padStart(3, '0')}  AX       V     C        ${inTc} ${outTc} ${inTc} ${outTc}`,
      `* FROM CLIP NAME: ${clip.label}`,
      '',
    );
  });
  return lines.join('\n');
}
