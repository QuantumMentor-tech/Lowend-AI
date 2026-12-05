import { useEffect, useMemo, useState } from 'react';
import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';
import { STYLE_PRESETS } from '../../../core/look/presets';
import { parseScript } from '../../../core/script';
import {
  analyzeScreenplay,
  characterCues,
  contentWarnings,
  estimateSequenceCost,
  microDramaIssues,
  suggestBeatSheet,
  suggestMicroDramaArc,
} from '../../../core/longform/planner';
import {
  DEFAULT_LONG_FORM,
  HONEST_EXPECTATIONS,
  type LongFormState,
} from '../../../shared/longform';
import type { ScriptWorkspace } from './useScriptWorkspace';

const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-slate-400';

const VOICES = ['en-US-AriaNeural', 'en-US-GuyNeural', 'en-US-JennyNeural', 'en-GB-SoniaNeural'];

function readState(projectId: string): LongFormState {
  try {
    const raw = localStorage.getItem(`lowend.longform.${projectId}`);
    return raw ? { ...DEFAULT_LONG_FORM, ...(JSON.parse(raw) as Partial<LongFormState>) } : DEFAULT_LONG_FORM;
  } catch {
    return DEFAULT_LONG_FORM;
  }
}

export default function LongFormPanel({ workspace }: { workspace: ScriptWorkspace }) {
  const { form, buildStoryboard, loadScenes, setView } = workspace;
  const [state, setState] = useState<LongFormState>(() => readState(workspace.projectId));
  const isFilm = form.mode === 'short_film';
  const isMicro = form.mode === 'micro_drama';

  useEffect(() => {
    try {
      localStorage.setItem(`lowend.longform.${workspace.projectId}`, JSON.stringify(state));
    } catch {
      /* optional draft persistence */
    }
  }, [state, workspace.projectId]);

  const structure = useMemo(() => analyzeScreenplay(form.script), [form.script]);
  const characters = useMemo(() => characterCues(form.script), [form.script]);
  const scenes = useMemo(() => parseScript(form.script).scenes, [form.script]);
  const warnings = contentWarnings(
    [state.film.logline, state.micro.hook, state.micro.cliffhanger, state.micro.seasonArc, form.script].join('\n'),
  );
  const microIssues = isMicro ? microDramaIssues(state.micro) : [];
  const patchFilm = (next: Partial<LongFormState['film']>) =>
    setState((current) => ({ ...current, film: { ...current.film, ...next } }));
  const patchMicro = (next: Partial<LongFormState['micro']>) =>
    setState((current) => ({ ...current, micro: { ...current.micro, ...next } }));
  const patchBible = (next: Partial<LongFormState['styleBible']>) =>
    setState((current) => ({ ...current, styleBible: { ...current.styleBible, ...next } }));

  const filmEstimate = estimateSequenceCost(scenes.length);
  const microEstimate = estimateSequenceCost(Math.max(1, Math.round(state.micro.episodeCount * 4)));

  const previewSequence = (sequenceIndex: number) => {
    const sequence = structure.acts.flatMap((act) => act.sequences)[sequenceIndex];
    if (!sequence) return;
    loadScenes(scenes.slice(sequence.firstScene, sequence.lastScene + 1), `${form.title || 'Preview'} â€” ${sequence.title}`);
    setView('board');
  };

  return (
    <div className="grid gap-4" data-testid="longform-panel">
      {isFilm && (
        <Card>
          <CardTitle>Short film / movie</CardTitle>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Acts &gt; Sequences &gt; Scenes. Write in screenplay style (scene headings, action,
            dialogue). Long builds are chunked by sequence, resumable, and can be cost-capped.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              Logline
              <input className={FIELD} value={state.film.logline} onChange={(e) => patchFilm({ logline: e.target.value })} />
            </label>
            <label className={LABEL}>
              Runtime (minutes)
              <input type="number" min={5} max={180} className={FIELD} value={state.film.runtimeMinutes} onChange={(e) => patchFilm({ runtimeMinutes: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Structure
              <select className={FIELD} value={state.film.structure} onChange={(e) => patchFilm({ structure: e.target.value as 'three-act' | 'five-act' })}>
                <option value="three-act">Three acts</option>
                <option value="five-act">Five acts</option>
              </select>
            </label>
            <label className={LABEL}>
              Cost cap (USD)
              <input type="number" min={0} step={0.5} className={FIELD} value={state.film.costCapUsd} onChange={(e) => patchFilm({ costCapUsd: Number(e.target.value) })} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => patchFilm({ beats: suggestBeatSheet(state.film) })}>
              Write beat sheet
            </Button>
            <Button variant="ghost" onClick={() => buildStoryboard()}>
              Build storyboard
            </Button>
            <Button variant="ghost" onClick={() => setView('board')}>
              Shot list / Auto Director
            </Button>
          </div>
          <label className={LABEL + ' mt-3'}>
            Beat sheet
            <textarea
              rows={4}
              className={FIELD}
              value={state.film.beats.join('\n')}
              onChange={(e) => patchFilm({ beats: e.target.value.split(/\r?\n/).filter(Boolean) })}
            />
          </label>
          <div className="mt-3 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800" data-testid="screenplay-structure">
            <p className="font-medium">
              {structure.acts.length} acts Â· {structure.acts.reduce((sum, act) => sum + act.sequences.length, 0)} sequences Â· {structure.sceneCount} scenes
            </p>
            {structure.acts.map((act) => (
              <div key={act.title} className="mt-2">
                <p className="font-medium">{act.title}</p>
                {act.sequences.map((sequence, sequenceIndex) => (
                  <div key={sequence.title} className="mt-1 flex flex-wrap items-center justify-between gap-2 pl-3">
                    <span>
                      {sequence.title} Â· {sequence.sceneCount} scenes Â· estimate $
                      {estimateSequenceCost(sequence.sceneCount).low.toFixed(2)}â€“$
                      {estimateSequenceCost(sequence.sceneCount).high.toFixed(2)}
                    </span>
                    <Button
                      variant="ghost"
                      data-testid={`preview-sequence-${sequenceIndex}`}
                      disabled={sequence.sceneCount === 0}
                      onClick={() => previewSequence(sequenceIndex)}
                    >
                      Preview one sequence
                    </Button>
                  </div>
                ))}
              </div>
            ))}
            <p className="mt-2 text-slate-500 dark:text-slate-400">
              Total estimate: ${filmEstimate.low.toFixed(2)}â€“${filmEstimate.high.toFixed(2)} Â· cap $
              {state.film.costCapUsd.toFixed(2)}. Chunked sequence builds resume from the last completed sequence.
            </p>
          </div>
        </Card>
      )}

      {isMicro && (
        <Card>
          <CardTitle>Micro-drama series</CardTitle>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Vertical 9:16, 60â€“120 second episodes, dialogue-heavy scenes, big captions and fast cuts.
            The hook must land in the first 3 seconds; every episode ends on a cliffhanger.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              Episode title
              <input className={FIELD} value={state.micro.title} onChange={(e) => patchMicro({ title: e.target.value })} />
            </label>
            <label className={LABEL}>
              Thumbnail
              <input className={FIELD} value={state.micro.thumbnail} onChange={(e) => patchMicro({ thumbnail: e.target.value })} />
            </label>
            <label className={LABEL}>
              Season episodes (10â€“60)
              <input type="number" min={10} max={60} className={FIELD} value={state.micro.episodeCount} onChange={(e) => patchMicro({ episodeCount: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Episode seconds (60â€“120)
              <input type="number" min={60} max={120} className={FIELD} value={state.micro.episodeSeconds} onChange={(e) => patchMicro({ episodeSeconds: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              First 3-second hook
              <input className={FIELD} value={state.micro.hook} onChange={(e) => patchMicro({ hook: e.target.value })} />
            </label>
            <label className={LABEL}>
              Episode cliffhanger
              <input className={FIELD} value={state.micro.cliffhanger} onChange={(e) => patchMicro({ cliffhanger: e.target.value })} />
            </label>
            <label className={LABEL + ' sm:col-span-2'}>
              Season arc
              <textarea rows={3} className={FIELD} value={state.micro.seasonArc} onChange={(e) => patchMicro({ seasonArc: e.target.value })} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={state.micro.bigCaptions} onChange={(e) => patchMicro({ bigCaptions: e.target.checked })} />Big captions</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={state.micro.fastCuts} onChange={(e) => patchMicro({ fastCuts: e.target.checked })} />Fast cuts</label>
            <Button variant="ghost" onClick={() => patchMicro({ seasonArc: suggestMicroDramaArc(state.micro).join('\n') })}>
              Plan season arc
            </Button>
          </div>
          {microIssues.length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-xs text-amber-700 dark:text-amber-300" data-testid="micro-issues">
              {microIssues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Estimate for {state.micro.episodeCount} episodes: ${microEstimate.low.toFixed(2)}â€“$
            {microEstimate.high.toFixed(2)}. Recurring season cast and places come from Characters;
            per-scene source overrides live in Storyboard &gt; Visuals.
          </p>
          <Button
            className="mt-3"
            disabled={microIssues.length > 0 || !state.voiceConsent || !state.aiDisclosureAcknowledged}
            onClick={() => setView('build')}
          >
            Export every episode
          </Button>
        </Card>
      )}

      <Card>
        <CardTitle>Style bible</CardTitle>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Reused by every episode of this project: look, music and colour grade.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className={LABEL}>Look
            <select className={FIELD} value={state.styleBible.styleId} onChange={(e) => patchBible({ styleId: e.target.value })}>
              {STYLE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
            </select>
          </label>
          <label className={LABEL}>Music style
            <input className={FIELD} value={state.styleBible.musicStyle} onChange={(e) => patchBible({ musicStyle: e.target.value })} />
          </label>
          <label className={LABEL}>Colour grade
            <input className={FIELD} value={state.styleBible.colourGrade} onChange={(e) => patchBible({ colourGrade: e.target.value })} />
          </label>
          <label className={LABEL + ' sm:col-span-3'}>Notes
            <textarea rows={2} className={FIELD} value={state.styleBible.notes} onChange={(e) => patchBible({ notes: e.target.value })} />
          </label>
        </div>
      </Card>

      <Card>
        <CardTitle>Cast voices and consent</CardTitle>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Per-character voices reuse the project cast. Voice cloning is only allowed with explicit consent.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {(characters.length ? characters : ['Narrator']).map((character) => {
            const current = state.characterVoices.find((entry) => entry.character === character)?.voice ?? VOICES[0];
            return (
              <label key={character} className={LABEL}>
                {character}
                <select
                  className={FIELD}
                  value={current}
                  onChange={(e) =>
                    setState((step) => ({
                      ...step,
                      characterVoices: [
                        ...step.characterVoices.filter((entry) => entry.character !== character),
                        { character, voice: e.target.value },
                      ],
                    }))
                  }
                >
                  {VOICES.map((voice) => <option key={voice} value={voice}>{voice}</option>)}
                </select>
              </label>
            );
          })}
        </div>
        <label className="mt-3 flex items-start gap-2 text-xs">
          <input type="checkbox" data-testid="voice-consent" checked={state.voiceConsent} onChange={(e) => setState((current) => ({ ...current, voiceConsent: e.target.checked }))} />
          I confirm I have permission from the voice owner to clone or synthesise this voice.
        </label>
        <label className="mt-2 flex items-start gap-2 text-xs">
          <input type="checkbox" data-testid="ai-disclosure" checked={state.aiDisclosureAcknowledged} onChange={(e) => setState((current) => ({ ...current, aiDisclosureAcknowledged: e.target.checked }))} />
          I will include an AI-content disclosure when exporting or publishing.
        </label>
      </Card>

      {warnings.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-700">
          <CardTitle>Content check</CardTitle>
          <ul className="mt-2 list-disc pl-5 text-xs text-amber-700 dark:text-amber-300" data-testid="content-warnings">
            {warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </Card>
      )}

      <Card>
        <CardTitle>What to expect</CardTitle>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{HONEST_EXPECTATIONS}</p>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          AI-content disclosure reminder: label exports as AI-generated where required. Per-scene source
          override is available in Storyboard &gt; Visuals; character and place consistency use the
          existing reference sheets.
        </p>
      </Card>
    </div>
  );
}

