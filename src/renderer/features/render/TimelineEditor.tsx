import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';
import type { EditorClip, EditorTimeline, TimelineIssue } from '../../../shared/editor';
import {
  applyFix,
  buildEditorTimeline,
  checkTimeline,
  clipsAt,
  moveClip,
  setVoiceLinked,
  snapSeconds,
  trimClip,
} from '../../../core/editor/timeline';
import { buildEdl, buildEditorSrt, buildFcpXml, buildPremiereXml } from '../../../core/editor/exports';
import type { ScriptWorkspace } from '../script/useScriptWorkspace';

const TRACKS = [
  ['captions', 'Captions'],
  ['pictures', 'Pictures / Video'],
  ['voice', 'Voice'],
  ['clipAudio', 'Clip audio'],
  ['sfx', 'SFX'],
  ['music', 'Music'],
] as const;

function stamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function download(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function TimelineEditor({ workspace }: { workspace: ScriptWorkspace }) {
  const initial = useMemo(
    () =>
      buildEditorTimeline(
        workspace.projectId,
        workspace.project.scenes.map((scene) => ({
          idx: scene.idx,
          title: scene.chapter || `Scene ${scene.idx + 1}`,
          text: scene.narration,
          durationSec: Math.max(2.5, Math.min(8, scene.narration.split(/\s+/).length / 2.6 || 3)),
          imagePath: null,
        })),
        '16:9',
      ),
    [workspace.projectId, workspace.project.scenes],
  );
  const [history, setHistory] = useState<EditorTimeline[]>([initial]);
  const [cursor, setCursor] = useState(0);
  const timeline = history[cursor] ?? initial;
  const [zoom, setZoom] = useState(80);
  const [snap, setSnap] = useState(0.25);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const issues = useMemo(() => checkTimeline(timeline), [timeline]);
  const selected = timeline.clips.find((clip) => clip.id === selectedId) ?? null;
  const activePicture = clipsAt(timeline, 'pictures', playhead)[0];
  const activeVoice = clipsAt(timeline, 'voice', playhead)[0];

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setPlayhead((time) => {
        if (time >= timeline.durationSec) {
          setPlaying(false);
          return 0;
        }
        return Math.min(timeline.durationSec, time + 0.1);
      });
    }, 100);
    return () => clearInterval(timer);
  }, [playing, timeline.durationSec]);

  const commit = (next: EditorTimeline) => {
    setHistory((stack) => [...stack.slice(0, cursor + 1), next].slice(-50));
    setCursor((value) => Math.min(value + 1, 49));
  };
  const update = (next: EditorTimeline) => {
    setHistory((stack) => {
      const copy = [...stack];
      copy[cursor] = next;
      return copy;
    });
  };

  const drag = (clip: EditorClip, event: ReactPointerEvent, mode: 'move' | 'trim') => {
    event.preventDefault();
    const startX = event.clientX;
    const base = timeline;
    const onMove = (moveEvent: PointerEvent) => {
      const delta = (moveEvent.clientX - startX) / zoom;
      const next =
        mode === 'move'
          ? moveClip(base, clip.id, clip.startSec + delta, snap)
          : trimClip(base, clip.id, clip.durationSec + delta, snap);
      update(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setHistory((stack) => [...stack.slice(0, cursor + 1), timeline].slice(-50));
      setCursor((value) => Math.min(value + 1, 49));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const importMedia = (file: File | undefined) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setMediaUrl(url);
    commit({
      ...timeline,
      clips: [
        ...timeline.clips,
        {
          id: `import-${Date.now()}`,
          track: 'pictures',
          startSec: snapSeconds(playhead, snap),
          durationSec: 4,
          label: file.name,
          path: file.name,
          media: file.type.startsWith('video') ? 'video' : 'still',
          previewUrl: url,
        },
      ],
    });
  };

  const replaceClip = (file: File | undefined) => {
    if (!file || !selected) return;
    const url = URL.createObjectURL(file);
    setMediaUrl(url);
    commit({
      ...timeline,
      clips: timeline.clips.map((clip) =>
        clip.id === selected.id ? { ...clip, label: file.name, path: file.name, previewUrl: url } : clip,
      ),
    });
  };

  const exportTimeline = (kind: 'srt' | 'fcpxml' | 'premiere' | 'edl') => {
    const name = `lowend-${workspace.projectId}`;
    if (kind === 'srt') download(`${name}.srt`, buildEditorSrt(timeline));
    else if (kind === 'fcpxml') download(`${name}.fcpxml`, buildFcpXml(timeline));
    else if (kind === 'premiere') download(`${name}.xml`, buildPremiereXml(timeline));
    else download(`${name}.edl`, buildEdl(timeline));
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>Timeline</CardTitle>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Drag clips to move, drag the right edge to trim, snap and zoom, then check the project before rendering.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="ghost" disabled={cursor === 0} onClick={() => setCursor((value) => Math.max(0, value - 1))}>Undo</Button>
          <Button variant="ghost" disabled={cursor >= history.length - 1} onClick={() => setCursor((value) => Math.min(history.length - 1, value + 1))}>Redo</Button>
          <Button variant="ghost" onClick={() => setPlaying((value) => !value)}>{playing ? 'Pause preview' : 'Play preview'}</Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono">{stamp(playhead)} / {stamp(timeline.durationSec)}</span>
        <label className="flex items-center gap-1">Zoom
          <input type="range" min={30} max={200} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <label className="flex items-center gap-1">Snap
          <select className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-950" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>
            <option value={0}>Off</option>
            <option value={0.1}>0.1s</option>
            <option value={0.25}>0.25s</option>
            <option value={0.5}>0.5s</option>
            <option value={1}>1s</option>
          </select>
        </label>
        <input ref={mediaInput} type="file" accept="image/*,video/*" className="hidden" data-testid="timeline-import-input" onChange={(e) => importMedia(e.target.files?.[0])} />
        <input ref={pictureInput} type="file" accept="image/*,video/*" className="hidden" data-testid="timeline-replace-input" onChange={(e) => replaceClip(e.target.files?.[0])} />
        <Button variant="ghost" onClick={() => mediaInput.current?.click()}>Import media</Button>
        {selected?.track === 'pictures' && <Button variant="ghost" onClick={() => pictureInput.current?.click()}>Replace clip</Button>}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_220px]">
        <div className="overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
          {TRACKS.map(([track, label]) => (
            <div key={track} className="flex border-b border-slate-200 last:border-0 dark:border-slate-800">
              <div className="w-28 shrink-0 bg-slate-50 px-2 py-2 text-[11px] font-medium dark:bg-slate-950">{label}</div>
              <div className="relative h-12 flex-1" style={{ width: timeline.durationSec * zoom + 120, minWidth: '100%' }}>
                {timeline.clips
                  .filter((clip) => clip.track === track)
                  .map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      data-testid={`timeline-clip-${clip.id}`}
                      onClick={() => setSelectedId(clip.id)}
                      onPointerDown={(event) => {
                        if (event.button === 0) drag(clip, event, 'move');
                      }}
                      className={`absolute top-1.5 h-9 overflow-hidden rounded border px-1 text-left text-[10px] ${
                        selectedId === clip.id
                          ? 'border-indigo-500 bg-indigo-100 dark:bg-indigo-500/20'
                          : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
                      }`}
                      style={{ left: clip.startSec * zoom, width: Math.max(18, clip.durationSec * zoom) }}
                    >
                      <span className="block truncate">{clip.label}</span>
                      <span className="block truncate text-[9px] text-slate-400">{stamp(clip.durationSec)}</span>
                      <span
                        role="separator"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          drag(clip, event, 'trim');
                        }}
                        className="absolute right-0 top-0 h-full w-1.5 cursor-ew-resize bg-slate-300/70 dark:bg-slate-600/70"
                      />
                    </button>
                  ))}
                <span className="pointer-events-none absolute bottom-0 top-0 border-l border-rose-500" style={{ left: playhead * zoom }} />
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800" data-testid="timeline-preview">
          <p className="text-[11px] uppercase tracking-wide text-slate-400">Live preview</p>
          <div className="mt-2 flex aspect-video items-center justify-center overflow-hidden rounded bg-slate-950 text-slate-400">
            {mediaUrl || activePicture?.previewUrl ? (
              <img src={mediaUrl ?? activePicture?.previewUrl} alt="timeline preview" className="h-full w-full object-cover" />
            ) : (
              <span>{activePicture?.label ?? 'No picture'}</span>
            )}
          </div>
          <p className="mt-1 line-clamp-3 text-[11px] text-slate-300">{activeVoice?.text ?? 'No voice at playhead.'}</p>
          {selected && (
            <div className="mt-3 space-y-2 border-t border-slate-200 pt-2 dark:border-slate-800">
              <p className="font-medium">{selected.label}</p>
              <label className="block text-[10px] uppercase text-slate-400">Start
                <input type="number" min={0} step={snap || 0.1} className="mt-0.5 w-full rounded border border-slate-300 px-1 py-0.5 dark:border-slate-700 dark:bg-slate-950" value={selected.startSec} onChange={(e) => commit(moveClip(timeline, selected.id, Number(e.target.value), snap))} />
              </label>
              <label className="block text-[10px] uppercase text-slate-400">Duration
                <input type="number" min={0.1} step={snap || 0.1} className="mt-0.5 w-full rounded border border-slate-300 px-1 py-0.5 dark:border-slate-700 dark:bg-slate-950" value={selected.durationSec} onChange={(e) => commit(trimClip(timeline, selected.id, Number(e.target.value), snap))} />
              </label>
              {selected.track === 'voice' && (
                <>
                  <button type="button" className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] dark:border-slate-700" onClick={() => commit(setVoiceLinked(timeline, selected.id, !selected.linked))}>
                    {selected.linked ? 'Unlink from scene' : 'Link to scene'}
                  </button>
                  <input className="w-full rounded border border-slate-300 px-1 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950" value={selected.text ?? ''} onChange={(e) => update({ ...timeline, clips: timeline.clips.map((clip) => clip.id === selected.id ? { ...clip, text: e.target.value } : clip) })} />
                  <Button variant="ghost" onClick={() => setMessage('Line marked for re-record. The voice job will render only this line.')}>Re-record this line</Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {message && <p role="status" className="mt-2 text-xs text-indigo-600 dark:text-indigo-300">{message}</p>}

      <div className="mt-3 rounded-lg border border-slate-200 p-2 text-xs dark:border-slate-800" data-testid="timeline-check">
        <div className="flex items-center justify-between">
          <p className="font-medium">Check and fix before render</p>
          <span className={issues.length ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-300'}>{issues.length ? `${issues.length} issue(s)` : 'No issues'}</span>
        </div>
        {issues.map((issue: TimelineIssue) => (
          <div key={issue.id} className="mt-1 flex items-center justify-between gap-2">
            <span className={issue.severity === 'error' ? 'text-rose-600 dark:text-rose-300' : 'text-amber-600 dark:text-amber-300'}>{issue.message}</span>
            {issue.fix && <Button variant="ghost" onClick={() => commit(applyFix(timeline, issue))}>Fix</Button>}
          </div>
        ))}
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button variant="ghost" onClick={() => exportTimeline('srt')}>Export SRT</Button>
          <Button variant="ghost" onClick={() => exportTimeline('fcpxml')}>FCPXML (FCP/Resolve)</Button>
          <Button variant="ghost" onClick={() => exportTimeline('premiere')}>Premiere XML</Button>
          <Button variant="ghost" onClick={() => exportTimeline('edl')}>EDL</Button>
        </div>
      </div>
    </Card>
  );
}


