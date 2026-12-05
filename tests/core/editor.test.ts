import { describe, expect, it } from 'vitest';
import {
  applyFix,
  buildEditorTimeline,
  buildShortsPlan,
  checkTimeline,
  moveClip,
  planDubbing,
  setVoiceLinked,
  trimClip,
} from '../../src/core/editor/timeline';
import { buildEdl, buildEditorSrt, buildFcpXml, buildPremiereXml } from '../../src/core/editor/exports';

const timeline = buildEditorTimeline(
  'p1',
  [
    { idx: 0, title: 'Opening', text: 'The town wakes.', durationSec: 3, imagePath: 'C:/img/a.png' },
    { idx: 1, title: 'Secret', text: 'A door opens.', durationSec: 4, imagePath: 'C:/img/b.png' },
  ],
  '9:16',
);

describe('timeline editor', () => {
  it('builds all required tracks, moves/trims with snapping and undoable checks', () => {
    expect(new Set(timeline.clips.map((clip) => clip.track))).toEqual(
      new Set(['pictures', 'voice', 'clipAudio']),
    );
    const moved = moveClip(timeline, 'picture-1', 3.14, 0.5);
    expect(moved.clips.find((clip) => clip.id === 'picture-1')?.startSec).toBe(3);
    const trimmed = trimClip(moved, 'picture-1', 1.9, 0.25);
    expect(trimmed.clips.find((clip) => clip.id === 'picture-1')?.durationSec).toBe(2);
    const unlinked = setVoiceLinked(trimmed, 'voice-1', false);
    expect(checkTimeline(unlinked).some((issue) => issue.fix === 'unlink-voice')).toBe(true);
    expect(checkTimeline(applyFix(unlinked, checkTimeline(unlinked).find((issue) => issue.fix === 'unlink-voice')!)).some((issue) => issue.fix === 'unlink-voice')).toBe(false);
  });

  it('plans 3/5/7/10 Shorts and multilingual dubbing', () => {
    expect(buildShortsPlan('Mia', 'A secret', '#drama #series', 7).items).toHaveLength(7);
    const dub = planDubbing(['es', 'fr'], 'Aria', true);
    expect(dub.steps.join(' ')).toContain('multilingual voice');
  });

  it('exports SRT, FCPXML 1.9, Premiere xmeml and CMX 3600', () => {
    expect(buildEditorSrt({ ...timeline, captions: [{ text: 'Hello', start: 0, end: 1 }] })).toContain('Hello');
    expect(buildFcpXml(timeline)).toContain('fcpxml version="1.9"');
    expect(buildPremiereXml(timeline)).toContain('<xmeml version="4">');
    expect(buildEdl(timeline)).toContain('FCM: NON-DROP FRAME');
  });
});
