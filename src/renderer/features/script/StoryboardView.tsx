import { useEffect, useMemo, useState } from 'react';
import {
  MAX_SCENE_SEC,
  deleteScene,
  dialogueToText,
  mergeScenes,
  moveScene,
  parseDialogueText,
  splitScene,
  updateScene,
  type EntityContext,
  type Project,
  type Scene,
} from '../../../core/script';
import { formatDuration, t } from '../../i18n';
import Button from '../../components/Button';
import { Card } from '../../components/Page';
import VisualsPanel from '../visuals/VisualsPanel';
import RenderPanel from '../render/RenderPanel';
import ShotsPanel from '../shots/ShotsPanel';
import { useJobs } from '../../hooks/useJobs';
import { projectLock } from '../../../core/jobs/lock';
import type { ScriptWorkspace } from './useScriptWorkspace';
import StoryboardWorkbench from './StoryboardWorkbench';
import type { PageId } from '../../lib/pages';

const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500';

interface SceneCardProps {
  scene: Scene;
  index: number;
  count: number;
  ctx: EntityContext;
  project: Project;
  onChange(scenes: Scene[]): void;
  scenes: Scene[];
}

/** Keeps a local draft so half-typed dialogue is not lost; commits on blur. */
function DialogueEditor({ value, onCommit }: { value: string; onCommit: (text: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className={LABEL}>
      {t('board.dialogue')}
      <textarea
        rows={2}
        className={FIELD}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && onCommit(draft)}
      />
    </label>
  );
}

function SceneCard({ scene, index, count, ctx, project, scenes, onChange }: SceneCardProps) {
  const place = scene.placeId ? (project.places.find((p) => p.id === scene.placeId)?.name ?? scene.placeId) : null;
  const over = scene.estDurationSec > MAX_SCENE_SEC;
  const castName = (id: string) => project.cast.find((c) => c.id === id)?.name ?? id;

  return (
    <li
      data-testid="scene-card"
      className={`rounded-xl border bg-white p-4 shadow-sm dark:bg-slate-900 ${
        over ? 'border-amber-300 dark:border-amber-500/40' : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm">{t('board.scene', { n: index + 1 })}</strong>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] ${
            over
              ? 'bg-amber-50 font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
          }`}
          data-testid="scene-duration"
        >
          {t('board.duration', { duration: formatDuration(scene.estDurationSec) })}
          {over && ` · ${t('board.overLimit', { max: MAX_SCENE_SEC })}`}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          aria-label={t('board.moveUp')}
          title={t('board.moveUp')}
          disabled={index === 0}
          onClick={() => onChange(moveScene(scenes, index, index - 1, ctx))}
          className="rounded-md border border-slate-300 px-2 py-0.5 text-xs disabled:opacity-40 dark:border-slate-700"
        >
          ↑
        </button>
        <button
          type="button"
          aria-label={t('board.moveDown')}
          title={t('board.moveDown')}
          disabled={index === count - 1}
          onClick={() => onChange(moveScene(scenes, index, index + 1, ctx))}
          className="rounded-md border border-slate-300 px-2 py-0.5 text-xs disabled:opacity-40 dark:border-slate-700"
        >
          ↓
        </button>
      </div>

      <div className="mt-3 grid gap-3">
        <label className={LABEL}>
          {t('board.chapter')}
          <input
            type="text"
            className={FIELD}
            value={scene.chapter}
            onChange={(e) => onChange(updateScene(scenes, index, { chapter: e.target.value }, ctx))}
          />
        </label>

        <label className={LABEL}>
          {t('board.narration')}
          <textarea
            id={`narr-${index}`}
            rows={3}
            className={FIELD}
            value={scene.narration}
            onChange={(e) => onChange(updateScene(scenes, index, { narration: e.target.value }, ctx))}
          />
        </label>

        <label className={LABEL}>
          {t('board.imgPrompt')}
          <textarea
            rows={2}
            className={FIELD}
            value={scene.imgPrompt}
            onChange={(e) => onChange(updateScene(scenes, index, { imgPrompt: e.target.value }, ctx))}
          />
        </label>

        <DialogueEditor
          value={dialogueToText(scene.dialogue)}
          onCommit={(text) => onChange(updateScene(scenes, index, { dialogue: parseDialogueText(text) }, ctx))}
        />
      </div>

      <div data-testid="auto-tags" className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          {t('board.autoTags')}
        </span>
        <span className="text-slate-400 dark:text-slate-500">{t('board.characters')}:</span>
        {scene.characterIds.length === 0 && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
            {t('board.none')}
          </span>
        )}
        {scene.characterIds.map((id) => (
          <span
            key={id}
            className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
          >
            {castName(id)}
          </span>
        ))}
        {scene.dialogue
          .filter((d) => d.speakerId === null)
          .map((d, k) => (
            <span
              key={`unknown-${k}`}
              className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300"
            >
              {t('board.unknownSpeaker', { name: d.speaker })}
            </span>
          ))}
        <span className="ml-2 text-slate-400 dark:text-slate-500">{t('board.place')}:</span>
        <span
          className={
            place
              ? 'rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'rounded-full bg-slate-100 px-2 py-0.5 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
          }
        >
          {place ?? t('board.none')}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          onClick={() => {
            const el = document.getElementById(`narr-${index}`) as HTMLTextAreaElement | null;
            onChange(splitScene(scenes, index, ctx, el?.selectionStart ?? undefined));
          }}
        >
          {t('board.split')}
        </Button>
        <Button disabled={index === count - 1} onClick={() => onChange(mergeScenes(scenes, index, ctx))}>
          {t('board.merge')}
        </Button>
        <Button variant="danger" onClick={() => onChange(deleteScene(scenes, index, ctx))}>
          {t('board.delete')}
        </Button>
      </div>
    </li>
  );
}

export default function StoryboardView({
  workspace,
  onNavigate,
}: {
  workspace: ScriptWorkspace;
  onNavigate?: (page: PageId) => void;
}) {
  const { project, setScenes, sendToScript, setView } = workspace;
  const { jobs } = useJobs();
  const lock = projectLock(jobs, workspace.projectId);
  const ctx = useMemo<EntityContext>(
    () => ({ cast: project.cast, places: project.places }),
    [project.cast, project.places],
  );
  const [sent, setSent] = useState(false);
  const total = project.scenes.reduce((n, scene) => n + scene.estDurationSec, 0);

  if (project.scenes.length === 0) {
    return (
      <Card>
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('board.empty')}</p>
        <div className="mt-3">
          <Button onClick={() => setView('create')}>{t('board.back')}</Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <StoryboardWorkbench workspace={workspace} onNavigate={onNavigate} />
      <div className="sr-only">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400" data-testid="board-summary">
          {t('board.summary', { scenes: project.scenes.length, duration: formatDuration(total) })}
        </p>
        <div className="flex gap-2">
          <Button onClick={() => setView('create')}>{t('board.back')}</Button>
          <Button
            variant="primary"
            onClick={() => {
              sendToScript();
              setSent(true);
            }}
          >
            {t('board.sendToScript')}
          </Button>
        </div>
      </div>

      {sent && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
        >
          {t('board.sentToScript')}
        </p>
      )}

      <VisualsPanel workspace={workspace} />

      <ShotsPanel projectId={workspace.projectId} scenes={project.scenes} locked={lock.locked} />

      <RenderPanel workspace={workspace} />

      <ol className="grid gap-3">
        {project.scenes.map((scene, index) => (
          <SceneCard
            key={`${scene.idx}-${index}`}
            scene={scene}
            index={index}
            count={project.scenes.length}
            ctx={ctx}
            project={project}
            scenes={project.scenes}
            onChange={setScenes}
          />
        ))}
      </ol>
      </div>
    </div>
  );
}
