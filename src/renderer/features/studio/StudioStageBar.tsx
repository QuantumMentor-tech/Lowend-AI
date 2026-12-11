// Studio bar shown above the workspace: the eight parts, their approval state,
// and an autosave that keeps the resumable snapshot current.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioProjectState, StudioStage } from '../../../shared/studio';
import { PROJECT_TYPE_LABEL, STUDIO_STAGE_LABEL, STUDIO_STAGE_ORDER } from '../../../shared/studio';
import { progressText } from '../../../core/studio/format';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Badge } from '../../design-system';
import type { ScriptWorkspace } from '../script/useScriptWorkspace';
import { stageForView } from './views';

const TONE: Record<string, 'success' | 'warning' | 'neutral'> = {
  approved: 'success',
  stale: 'warning',
  pending: 'neutral',
};

export default function StudioStageBar({
  workspace,
  onOpenLibrary,
}: {
  workspace: ScriptWorkspace;
  onOpenLibrary?(): void;
}) {
  const api = getApi();
  const [state, setState] = useState<StudioProjectState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState<StudioStage | null>(null);
  const saving = useRef(false);
  const pendingSave = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stage = stageForView(workspace.view);

  useEffect(() => {
    let mounted = true;
    if (!workspace.studioId) {
      setState(null);
      return () => {
        mounted = false;
      };
    }
    api.studio
      .state(workspace.studioId)
      .then((next) => {
        if (mounted) setState(next);
      })
      .catch((err) => {
        if (mounted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      mounted = false;
    };
  }, [api, workspace.studioId]);

  const snapshot = workspace.snapshotForStudio;
  const form = workspace.form;
  const project = workspace.project;
  const look = workspace.look;
  const focusScene = workspace.focusScene;
  const view = workspace.view;
  const studioId = workspace.studioId;

  useEffect(() => {
    if (!studioId) return undefined;
    if (pendingSave.current) clearTimeout(pendingSave.current);
    pendingSave.current = setTimeout(() => {
      if (saving.current) return;
      saving.current = true;
      void api.studio
        .save({ projectId: studioId, snapshot: snapshot(), stage: stageForView(view) })
        .then((next) => {
          setState(next);
          setError(null);
        })
        .catch((err) => setError(err instanceof Error ? err.message : String(err)))
        .finally(() => {
          saving.current = false;
        });
    }, 700);
    return () => {
      if (pendingSave.current) clearTimeout(pendingSave.current);
    };
  }, [api, studioId, form, project, look, focusScene, view, snapshot]);

  const approve = useCallback(
    async (target: StudioStage) => {
      if (!studioId) return;
      setApproving(target);
      setError(null);
      try {
        setState(await api.studio.approve(studioId, target));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setApproving(null);
      }
    },
    [api, studioId],
  );

  const stages = useMemo(() => state?.stages ?? [], [state]);
  if (!studioId || !state) return null;

  return (
    <div
      data-testid="studio-stage-bar"
      className="mb-4 rounded-xl border border-border bg-surface px-3 py-2.5 shadow-raised"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-body font-semibold">{state.title}</span>
        <Badge tone="info">{PROJECT_TYPE_LABEL[state.type]}</Badge>
        <span className="text-caption text-text-muted">{progressText(state.type, state.format, state.progress)}</span>
        <span className="flex-1" />
        <Button variant="ghost" data-testid="studio-open-library" onClick={onOpenLibrary}>
          {t('studio.openLibrary')}
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap items-stretch gap-1.5" data-testid="studio-stages">
        {STUDIO_STAGE_ORDER.map((entry) => {
          const viewEntry = stages.find((item) => item.stage === entry);
          const status = viewEntry?.status ?? 'pending';
          return (
            <div
              key={entry}
              data-testid={`studio-stage-${entry}`}
              data-status={status}
              className={`flex min-w-24 flex-col gap-1 rounded-lg border px-2 py-1.5 ${
                entry === stage ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              <span className="flex items-center justify-between gap-2 text-caption font-medium">
                {STUDIO_STAGE_LABEL[entry]}
                <Badge tone={TONE[status]}>{t(`studio.status.${status}`)}</Badge>
              </span>
              <Button
                data-testid={`studio-approve-${entry}`}
                variant={status === 'approved' ? 'ghost' : 'default'}
                disabled={approving !== null}
                onClick={() => void approve(entry)}
                className="px-1.5 py-0.5 text-[11px]"
              >
                {approving === entry ? t('studio.approving') : status === 'approved' ? t('studio.reapprove') : t('studio.approve')}
              </Button>
            </div>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-caption text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
