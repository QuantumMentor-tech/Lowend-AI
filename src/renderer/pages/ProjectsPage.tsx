// Title library: create a Studio title, resume it at its exact stage, approve
// parts, edit the continuity ledger and regenerate the master document.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Project } from '../../core/script';
import type { LookSettings } from '../../shared/look';
import type { RhymeSettings } from '../../shared/formats';
import type {
  ContinuityContext,
  ContinuityIssue,
  StudioFormatSettings,
  StudioLibraryEntry,
  StudioProjectState,
  StudioProjectType,
  StudioProgress,
  StudioStage,
  StudioSummaryInput,
} from '../../shared/studio';
import {
  DEFAULT_STUDIO_FORMAT,
  PROJECT_TYPE_LABEL,
  STUDIO_PROJECT_TYPES,
  STUDIO_STAGE_LABEL,
  STUDIO_STAGE_ORDER,
} from '../../shared/studio';
import { progressText } from '../../core/studio/format';
import { getApi } from '../lib/bridge';
import { t } from '../i18n';
import Button from '../components/Button';
import { Card, CardTitle, PageHeader } from '../components/Page';
import { Badge } from '../design-system';
import type { CreateForm, ScriptWorkspace } from '../features/script/useScriptWorkspace';
import { viewForStage } from '../features/studio/views';
import DirectorWorkflowPanel from '../features/studio/DirectorWorkflowPanel';

const FIELD =
  'w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-body text-text outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const EMPTY_SUMMARY = JSON.stringify(
  {
    season: 1,
    episode: 1,
    events: [],
    characterStates: [],
    relationshipChanges: [],
    openThreads: [],
    sceneCitations: [],
  },
  null,
  2,
);

const STATUS_TONE: Record<string, 'success' | 'warning' | 'neutral'> = {
  approved: 'success',
  stale: 'warning',
  pending: 'neutral',
};

export default function ProjectsPage({
  workspace,
  onOpen,
}: {
  workspace: ScriptWorkspace;
  onOpen?(): void;
}) {
  const api = getApi();
  const [entries, setEntries] = useState<StudioLibraryEntry[]>([]);
  const [selected, setSelected] = useState<StudioProjectState | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'library' | 'director'>('library');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<StudioProjectType>('series');
  const [format, setFormat] = useState<StudioFormatSettings>(DEFAULT_STUDIO_FORMAT.series);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bible, setBible] = useState('');
  const [summaryDraft, setSummaryDraft] = useState(EMPTY_SUMMARY);
  const [issues, setIssues] = useState<ContinuityIssue[]>([]);
  const [context, setContext] = useState<ContinuityContext | null>(null);
  const [rename, setRename] = useState('');
  const [position, setPosition] = useState({ season: 1, episode: 1, part: 1 });

  const refresh = useCallback(async () => {
    try {
      setEntries(await api.studio.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setFormat(DEFAULT_STUDIO_FORMAT[type]);
  }, [type]);

  const load = useCallback(
    async (projectId: string) => {
      const state = await api.studio.state(projectId);
      setSelected(state);
      if (state) {
        setBible(state.bible.text);
        setRename(state.title);
        setPosition({
          season: state.progress.currentSeason,
          episode: state.progress.currentEpisode,
          part: state.progress.currentPart,
        });
        const locator = state.summaries[state.summaries.length - 1];
        setSummaryDraft(
          locator
            ? JSON.stringify(
                {
                  season: locator.season,
                  episode: locator.episode,
                  events: locator.events,
                  characterStates: locator.characterStates,
                  relationshipChanges: locator.relationshipChanges,
                  openThreads: locator.openThreads,
                  sceneCitations: locator.sceneCitations,
                },
                null,
                2,
              )
            : EMPTY_SUMMARY,
        );
        setIssues([]);
        setContext(null);
      }
      return state;
    },
    [api],
  );

  const hydrate = useCallback(
    (state: StudioProjectState) => {
      const snapshot = state.snapshot;
      const raw = (snapshot.project ?? {}) as Partial<Project>;
      const project: Project = {
        title: String(raw.title ?? state.title),
        thumbnail: String(raw.thumbnail ?? ''),
        cast: Array.isArray(raw.cast) ? raw.cast : [],
        places: Array.isArray(raw.places) ? raw.places : [],
        scenes: Array.isArray(raw.scenes) ? raw.scenes : [],
      };
      workspace.hydrateStudio({
        projectId: state.projectId,
        studioId: state.projectId,
        type: state.type,
        form: (snapshot.form ?? {}) as Partial<CreateForm>,
        project,
        look: (snapshot.look ?? null) as LookSettings | null,
        myStyleId: snapshot.myStyleId ?? null,
        lyrics: snapshot.lyrics ?? '',
        linesPerPicture: (snapshot.linesPerPicture ?? 2) as 1 | 2 | 4,
        rhymeSettings: (snapshot.rhymeSettings ?? null) as RhymeSettings | null,
        view: viewForStage(state.stage),
        focusScene: snapshot.focusScene ?? null,
      });
      onOpen?.();
    },
    [onOpen, workspace],
  );

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const state = await api.studio.create({ title: title.trim() || 'Untitled title', type, format });
      setTitle('');
      setSelected(state);
      await refresh();
      hydrate(state);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const approve = async (stage: StudioStage) => {
    if (!selected) return;
    setBusy(true);
    try {
      setSelected(await api.studio.approve(selected.projectId, stage));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveBible = async (approveNow: boolean) => {
    if (!selected) return;
    setBusy(true);
    try {
      const saved = await api.studio.continuity.saveBible(selected.projectId, bible);
      setSelected(approveNow ? await api.studio.continuity.approveBible(saved.projectId) : saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveSummary = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const input = JSON.parse(summaryDraft) as StudioSummaryInput;
      setSelected(await api.studio.continuity.saveSummary(selected.projectId, input));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const approveSummary = async (summaryId: string) => {
    if (!selected) return;
    setSelected(await api.studio.continuity.approveSummary(selected.projectId, summaryId));
  };

  const check = async () => {
    if (!selected) return;
    setIssues(await api.studio.continuity.check(selected.projectId));
  };

  const buildContext = async () => {
    if (!selected) return;
    setContext(await api.studio.continuity.context(selected.projectId, 600, 'story so far'));
  };

  const renameTitle = async () => {
    if (!selected || !rename.trim()) return;
    setBusy(true);
    try {
      setSelected(await api.studio.rename(selected.projectId, rename.trim()));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    if (!selected) return;
    const result = await api.studio.regenerateDoc(selected.projectId);
    if (!result.ok) setError(result.error ?? 'Could not write the document.');
    else setError(null);
  };

  const savePosition = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      setSelected(
        await api.studio.setPosition(selected.projectId, {
          currentSeason: position.season,
          currentEpisode: position.episode,
          currentPart: position.part,
        }),
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const completeUnit = async () => {
    if (!selected) return;
    const p = selected.progress;
    const f = selected.format;
    let next: Partial<StudioProgress> = {};
    if (selected.type === 'series') {
      next =
        p.currentEpisode < f.episodesPerSeason
          ? { currentEpisode: p.currentEpisode + 1, completedEpisodes: p.completedEpisodes + 1 }
          : {
              currentEpisode: 1,
              currentSeason: Math.min(f.seasons, p.currentSeason + 1),
              completedEpisodes: 0,
              completedSeasons: p.completedSeasons + 1,
            };
    } else if (selected.type === 'film') {
      next = { currentPart: Math.min(f.parts, p.currentPart + 1), completedParts: p.completedParts + 1 };
    } else if (selected.type === 'short') {
      next = { currentEpisode: Math.min(f.episodes, p.currentEpisode + 1), completedEpisodes: p.completedEpisodes + 1 };
    } else {
      next = { completedParts: p.completedParts + 1 };
    }
    setBusy(true);
    try {
      const updated = await api.studio.setPosition(selected.projectId, next);
      setSelected(updated);
      setPosition({
        season: updated.progress.currentSeason,
        episode: updated.progress.currentEpisode,
        part: updated.progress.currentPart,
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const fields = useMemo(() => {
    const entriesList: { key: keyof StudioFormatSettings; label: string }[] = [];
    if (type === 'film') entriesList.push({ key: 'seasons', label: 'Seasons' }, { key: 'parts', label: 'Parts' });
    if (type === 'series') {
      entriesList.push(
        { key: 'seasons', label: 'Seasons' },
        { key: 'episodesPerSeason', label: 'Episodes per season' },
      );
    }
    if (type === 'short') entriesList.push({ key: 'episodes', label: 'Episodes' });
    entriesList.push({ key: 'episodeSeconds', label: 'Seconds per episode/part' });
    return entriesList;
  }, [type]);

  return (
    <div>
      <PageHeader title={t('page.projects.title')} lede={t('studio.lede')} />
      <div className="studio-context" role="group" aria-label="Project workspace">
        <button type="button" aria-current={workspaceTab === 'library' ? 'page' : undefined} onClick={() => setWorkspaceTab('library')}>Project library</button>
        <button type="button" aria-current={workspaceTab === 'director' ? 'page' : undefined} onClick={() => setWorkspaceTab('director')}>Director Studio</button>
      </div>

      <div hidden={workspaceTab !== 'library'}>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(248px,1fr)_minmax(0,2fr)]">
        <Card>
          <CardTitle>{t('studio.newTitle')}</CardTitle>
          <div className="mt-3 grid gap-2">
            <label className="text-caption uppercase tracking-wide text-text-muted">
              {t('studio.title')}
              <input
                data-testid="studio-new-title"
                className={`${FIELD} mt-1`}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('studio.titlePlaceholder')}
              />
            </label>
            <label className="text-caption uppercase tracking-wide text-text-muted">
              {t('studio.type')}
              <select
                data-testid="studio-new-type"
                className={`${FIELD} mt-1`}
                value={type}
                onChange={(event) => setType(event.target.value as StudioProjectType)}
              >
                {STUDIO_PROJECT_TYPES.map((entry) => (
                  <option key={entry} value={entry}>
                    {PROJECT_TYPE_LABEL[entry]}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {fields.map((entry) => (
                <label key={entry.key} className="text-caption uppercase tracking-wide text-text-muted">
                  {entry.label}
                  <input
                    type="number"
                    min={1}
                    data-testid={`studio-new-${entry.key}`}
                    className={`${FIELD} mt-1`}
                    value={format[entry.key]}
                    onChange={(event) =>
                      setFormat((prev) => ({ ...prev, [entry.key]: Number(event.target.value) || 1 }))
                    }
                  />
                </label>
              ))}
            </div>
            <Button variant="primary" data-testid="studio-create" disabled={busy} onClick={() => void create()}>
              {t('studio.create')}
            </Button>
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <CardTitle>{t('studio.library')}</CardTitle>
            <Button variant="ghost" onClick={() => void refresh()}>
              {t('studio.refresh')}
            </Button>
          </div>
          {entries.length === 0 ? (
            <p className="mt-3 text-body text-text-muted">{t('studio.empty')}</p>
          ) : (
            <ul className="mt-3 grid gap-1.5" data-testid="studio-library">
              {entries.map((entry) => (
                <li
                  key={entry.projectId}
                  data-testid="studio-library-item"
                  className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-3 transition-colors ${
                    selected?.projectId === entry.projectId ? 'border-primary bg-primary/5' : 'border-border'
                  }`}
                >
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => void load(entry.projectId)}>
                    <span className="block text-body font-medium">{entry.title}</span>
                    <span className="block text-caption text-text-muted">
                      {PROJECT_TYPE_LABEL[entry.type]} · {entry.progressText} · {STUDIO_STAGE_LABEL[entry.lastStage]}
                    </span>
                  </button>
                  <Button
                    data-testid={`studio-resume-${entry.projectId}`}
                    variant={selected?.projectId === entry.projectId ? 'primary' : 'default'}
                    disabled={busy}
                    onClick={async () => {
                      const state = await load(entry.projectId);
                      if (state) hydrate(state);
                    }}
                  >
                    {t('studio.resume')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {selected && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2" data-testid="studio-detail">
          <Card>
            <CardTitle>{selected.title}</CardTitle>
            <p className="mt-1 text-caption text-text-muted">
              {PROJECT_TYPE_LABEL[selected.type]} · {progressText(selected.type, selected.format, selected.progress)}
            </p>
            <p className="mt-1 break-all text-caption text-text-muted">{selected.folder?.folderPath ?? 'No folder yet'}</p>
            <div className="mt-2 flex flex-wrap items-end gap-2" data-testid="studio-position">
              {(selected.type === 'film' || selected.type === 'series') && (
                <label className="text-caption uppercase tracking-wide text-text-muted">
                  {t('studio.season')}
                  <input
                    type="number"
                    min={1}
                    className={`${FIELD} mt-1 w-20`}
                    value={position.season}
                    onChange={(event) => setPosition((prev) => ({ ...prev, season: Number(event.target.value) || 1 }))}
                  />
                </label>
              )}
              {(selected.type === 'series' || selected.type === 'short') && (
                <label className="text-caption uppercase tracking-wide text-text-muted">
                  {t('studio.episode')}
                  <input
                    type="number"
                    min={1}
                    className={`${FIELD} mt-1 w-20`}
                    value={position.episode}
                    onChange={(event) => setPosition((prev) => ({ ...prev, episode: Number(event.target.value) || 1 }))}
                  />
                </label>
              )}
              {selected.type === 'film' && (
                <label className="text-caption uppercase tracking-wide text-text-muted">
                  {t('studio.part')}
                  <input
                    type="number"
                    min={1}
                    className={`${FIELD} mt-1 w-20`}
                    value={position.part}
                    onChange={(event) => setPosition((prev) => ({ ...prev, part: Number(event.target.value) || 1 }))}
                  />
                </label>
              )}
              <Button data-testid="studio-set-position" onClick={() => void savePosition()} disabled={busy}>
                {t('studio.setPosition')}
              </Button>
              <Button data-testid="studio-complete-unit" onClick={() => void completeUnit()} disabled={busy}>
                {t('studio.markComplete')}
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button data-testid="studio-doc" onClick={() => void regenerate()}>
                {t('studio.regenerateDoc')}
              </Button>
              <input
                className={`${FIELD} max-w-56`}
                value={rename}
                onChange={(event) => setRename(event.target.value)}
                aria-label={t('studio.rename')}
              />
              <Button data-testid="studio-rename" onClick={() => void renameTitle()} disabled={busy}>
                {t('studio.rename')}
              </Button>
            </div>

            <h3 className="mt-4 text-caption font-semibold uppercase tracking-wide text-text-muted">
              {t('studio.approvals')}
            </h3>
            <ul className="mt-2 grid gap-1" data-testid="studio-approvals">
              {STUDIO_STAGE_ORDER.map((stage) => {
                const view = selected.stages.find((entry) => entry.stage === stage);
                const status = view?.status ?? 'pending';
                return (
                  <li key={stage} className="flex items-center gap-2 text-caption">
                    <span className="w-28 font-medium">{STUDIO_STAGE_LABEL[stage]}</span>
                    <Badge tone={STATUS_TONE[status]}>{t(`studio.status.${status}`)}</Badge>
                    <span className="min-w-0 flex-1 truncate text-text-muted">
                      {view?.approvedBy ? `${view.approvedBy} · ${new Date(view.approvedAt ?? 0).toLocaleString()}` : ''}
                    </span>
                    <Button data-testid={`studio-detail-approve-${stage}`} onClick={() => void approve(stage)} disabled={busy}>
                      {t('studio.approve')}
                    </Button>
                  </li>
                );
              })}
            </ul>
            {selected.stage && (
              <p className="mt-2 text-caption text-text-muted">
                {t('studio.lastStage')}: {STUDIO_STAGE_LABEL[selected.stage]}
              </p>
            )}
          </Card>

          <Card>
            <CardTitle>{t('studio.continuity')}</CardTitle>
            <label className="mt-2 block text-caption uppercase tracking-wide text-text-muted">
              {t('studio.bible')}
              <textarea
                data-testid="studio-bible"
                className={`${FIELD} mt-1 min-h-32`}
                value={bible}
                onChange={(event) => setBible(event.target.value)}
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button data-testid="studio-bible-save" onClick={() => void saveBible(false)} disabled={busy}>
                {t('studio.saveDraft')}
              </Button>
              <Button data-testid="studio-bible-approve" onClick={() => void saveBible(true)} disabled={busy}>
                {t('studio.approve')}
              </Button>
              <Badge tone={selected.bible.approved ? 'success' : 'neutral'}>
                {selected.bible.approved ? t('studio.status.approved') : t('studio.status.pending')}
              </Badge>
            </div>

            <label className="mt-3 block text-caption uppercase tracking-wide text-text-muted">
              {t('studio.summaryJson')}
              <textarea
                data-testid="studio-summary"
                className={`${FIELD} mt-1 min-h-36 font-mono text-caption`}
                value={summaryDraft}
                onChange={(event) => setSummaryDraft(event.target.value)}
              />
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button data-testid="studio-summary-save" onClick={() => void saveSummary()} disabled={busy}>
                {t('studio.saveSummary')}
              </Button>
              <Button data-testid="studio-check" onClick={() => void check()}>
                {t('studio.check')}
              </Button>
              <Button data-testid="studio-context" onClick={() => void buildContext()}>
                {t('studio.context')}
              </Button>
            </div>

            {selected.summaries.length > 0 && (
              <ul className="mt-3 grid gap-1" data-testid="studio-summaries">
                {selected.summaries.map((summary) => (
                  <li key={summary.id} className="flex items-center gap-2 text-caption">
                    <span className="w-16">S{summary.season} E{summary.episode}</span>
                    <Badge tone={summary.approved ? 'success' : 'neutral'}>
                      {summary.approved ? t('studio.status.approved') : t('studio.status.pending')}
                    </Badge>
                    <span className="min-w-0 flex-1 truncate text-text-muted">{summary.events.join('; ')}</span>
                    {!summary.approved && (
                      <Button
                        data-testid={`studio-summary-approve-${summary.id}`}
                        onClick={() => void approveSummary(summary.id)}
                      >
                        {t('studio.approve')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {issues.length > 0 && (
              <ul className="mt-3 grid gap-1" data-testid="studio-issues">
                {issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`} className="text-caption text-warning">
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
            {context && (
              <details className="mt-3" data-testid="studio-context-preview">
                <summary className="cursor-pointer text-caption text-text-muted">
                  {t('studio.contextTokens', { tokens: context.tokens })}
                </summary>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap text-caption text-text-muted">
                  {context.text || t('studio.contextEmpty')}
                </pre>
              </details>
            )}
          </Card>
        </div>
      )}

      </div>
      <div hidden={workspaceTab !== 'director'}>
        <DirectorWorkflowPanel onProjectCreated={() => void refresh()} />
      </div>
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-body text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
