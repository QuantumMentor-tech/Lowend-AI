import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Pacing,
  VisualAssetInfo,
  VisualControls,
  VisualSettings,
  VisualSource,
  VisualsSnapshot,
} from '../../../shared/visuals';
import { copyPromptText } from '../../../core/visuals/prompt';
import { formatUsd } from '../../../core/providers/pricing';
import type { ScriptWorkspace } from '../script/useScriptWorkspace';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';

const FIELD =
  'rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const PACINGS: Pacing[] = ['fast', 'normal', 'calm'];
const SOURCES: VisualSource[] = ['auto', 'stock', 'ai'];

const KEY_LINKS = [
  { label: 'Pixabay', url: 'https://pixabay.com/api/docs/' },
  { label: 'Pexels', url: 'https://www.pexels.com/api/new/' },
  { label: 'fal.ai', url: 'https://fal.ai/dashboard/keys' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/keys' },
];

export default function VisualsPanel({ workspace }: { workspace: ScriptWorkspace }) {
  const api = getApi();
  const [settings, setSettings] = useState<VisualSettings>({
    pacing: 'normal',
    source: 'auto',
    aspect: '16:9',
    mood: '',
  });
  const [snapshot, setSnapshot] = useState<VisualsSnapshot | null>(null);
  const [assets, setAssets] = useState<VisualAssetInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const scenes = useMemo(() => {
    const castNames = new Map(workspace.project.cast.map((entity) => [entity.id, entity.name]));
    const placeNames = new Map(workspace.project.places.map((entity) => [entity.id, entity.name]));
    return workspace.project.scenes.map((scene) => ({
      idx: scene.idx,
      chapter: scene.chapter,
      narration: scene.narration,
      imgPrompt: scene.imgPrompt,
      characterNames: scene.characterIds.map((id) => castNames.get(id)).filter((name): name is string => Boolean(name)),
      placeName: scene.placeId ? (placeNames.get(scene.placeId) ?? null) : null,
    }));
  }, [workspace.project.scenes, workspace.project.cast, workspace.project.places]);

  const controls: VisualControls = { projectId: workspace.projectId, scenes, settings };
  const planKey = JSON.stringify([scenes.map((s) => [s.idx, s.imgPrompt, s.narration]), settings]);

  useEffect(() => {
    let mounted = true;
    api.visuals
      .plan(controls)
      .then((next) => {
        if (mounted) setSnapshot(next);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, planKey, workspace.projectId]);

  const reloadAssets = useCallback(async () => {
    try {
      setAssets(await api.visuals.assets(workspace.projectId));
    } catch {
      setAssets([]);
    }
  }, [api, workspace.projectId]);

  useEffect(() => {
    void reloadAssets();
  }, [reloadAssets, snapshot?.plan.pictureCount]);

  const assetFor = (sceneIdx: number): VisualAssetInfo | undefined => {
    const mapping = snapshot?.plan.sceneMap[sceneIdx];
    if (!mapping) return undefined;
    return assets.find((asset) => asset.groupIndex === mapping.group);
  };

  const run = async (
    label: string,
    fn: () => Promise<
      { ok: boolean; error?: string } | { ok: true; value: unknown } | { ok: false; error: { message: string } }
    >,
  ) => {
    setBusy(label);
    setMessage(null);
    try {
      const result = (await fn()) as { ok: boolean; error?: string | { message: string } };
      if (!result.ok) {
        setMessage({
          tone: 'error',
          text: typeof result.error === 'string' ? result.error : (result.error?.message ?? t('visuals.failed')),
        });
      }
      await reloadAssets();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('visuals.failed') });
    } finally {
      setBusy(null);
    }
  };

  const fill = async () => {
    setBusy('fill');
    setMessage(null);
    const result = await api.visuals.fill(controls);
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: 'error', text: result.error ?? t('visuals.failed') });
      return;
    }
    setMessage({ tone: 'ok', text: t('visuals.queued', { count: snapshot?.plan.pictureCount ?? 0 }) });
    setTimeout(() => void reloadAssets(), 1500);
  };

  const anchorOf = (sceneIdx: number): boolean => {
    const mapping = snapshot?.plan.sceneMap[sceneIdx];
    if (!mapping || !snapshot) return false;
    return snapshot.plan.groups[mapping.group]?.scenes[0]?.idx === sceneIdx;
  };

  const groupPrompt = (sceneIdx: number): string => {
    const mapping = snapshot?.plan.sceneMap[sceneIdx];
    if (!mapping || !snapshot) return '';
    return snapshot.plan.groups[mapping.group]?.prompt ?? '';
  };

  const estimate = snapshot?.estimate;
  const noSource = snapshot ? !snapshot.stockReady && !snapshot.aiReady : false;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('visuals.title')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-slate-500 dark:text-slate-400">{t('visuals.lede')}</p>
        </div>
        {estimate && (
          <span
            data-testid="visual-cost"
            data-amount={estimate.amount}
            className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
          >
            {estimate.high && estimate.high > estimate.amount
              ? `≈ ${formatUsd(estimate.low ?? estimate.amount)}–${formatUsd(estimate.high)}`
              : t('visuals.cost', { amount: formatUsd(estimate.amount) })}
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div
          className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700"
          role="group"
          aria-label={t('visuals.pacing')}
        >
          {PACINGS.map((pacing) => (
            <button
              key={pacing}
              type="button"
              data-testid={'pacing-' + pacing}
              aria-pressed={settings.pacing === pacing}
              onClick={() => setSettings((prev) => ({ ...prev, pacing }))}
              className={
                settings.pacing === pacing
                  ? 'rounded-md bg-indigo-500 px-2.5 py-1 text-xs font-medium text-white'
                  : 'rounded-md px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300'
              }
            >
              {t('visuals.pacing.' + pacing)}
            </button>
          ))}
        </div>

        <div
          className="inline-flex rounded-lg border border-slate-300 p-1 dark:border-slate-700"
          role="group"
          aria-label={t('visuals.source')}
        >
          {SOURCES.map((source) => (
            <button
              key={source}
              type="button"
              data-testid={'source-' + source}
              aria-pressed={settings.source === source}
              onClick={() => setSettings((prev) => ({ ...prev, source }))}
              className={
                settings.source === source
                  ? 'rounded-md bg-indigo-500 px-2.5 py-1 text-xs font-medium text-white'
                  : 'rounded-md px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300'
              }
            >
              {t('visuals.source.' + source)}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {t('visuals.mood')}
          <input
            type="text"
            data-testid="visual-mood"
            className={FIELD}
            value={settings.mood}
            placeholder={t('visuals.moodPlaceholder')}
            onChange={(e) => setSettings((prev) => ({ ...prev, mood: e.target.value }))}
          />
        </label>

        <span className="flex-1" />

        <Button
          variant="primary"
          data-testid="visual-fill"
          disabled={busy !== null || scenes.length === 0 || noSource}
          onClick={() => void fill()}
        >
          {busy === 'fill' ? t('visuals.filling') : t('visuals.fill')}
        </Button>
      </div>

      {estimate && (
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="visual-summary">
          {t('visuals.summary', {
            pictures: estimate.pictureCount,
            stock: estimate.stockPictures,
            ai: estimate.aiPictures,
          })}{' '}
          · {estimate.note}
        </p>
      )}

      {noSource && (
        <div
          data-testid="visual-keys"
          className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {t('visuals.needKey')}{' '}
          {KEY_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="mx-1 underline decoration-dotted"
            >
              {link.label}
            </a>
          ))}
        </div>
      )}

      {message && (
        <p
          role="status"
          data-testid="visual-message"
          className={
            message.tone === 'ok'
              ? 'mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
          }
        >
          {message.text}
        </p>
      )}

      <ul className="mt-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
        {workspace.project.scenes.map((scene) => {
          const mapping = snapshot?.plan.sceneMap[scene.idx];
          const asset = assetFor(scene.idx);
          const anchor = anchorOf(scene.idx);
          const mappingInfo = mapping ?? { group: 0, variant: 'wide' as const, camera: 'none' as const };
          return (
            <li
              key={scene.idx}
              data-testid={'visual-scene-' + scene.idx}
              className="flex flex-wrap items-center gap-2 py-2"
            >
              <span className="w-16 text-slate-400 dark:text-slate-500">{t('board.scene', { n: scene.idx + 1 })}</span>
              <span className="w-24 text-slate-500 dark:text-slate-400">
                {t('visuals.pictureN', { n: mappingInfo.group + 1 })} · {t('visuals.variant.' + mappingInfo.variant)}
              </span>
              <span className="w-28 text-slate-500 dark:text-slate-400">{t('camera.' + mappingInfo.camera)}</span>
              <span className="min-w-0 flex-1 truncate" data-testid={'visual-source-' + scene.idx}>
                {asset ? asset.source + ' · ' + asset.provider + ' · ' + asset.license : t('visuals.noPicture')}
              </span>
              {asset?.warnings?.length ? (
                <span
                  data-testid={'visual-warning-' + scene.idx}
                  title={asset.warnings.join(' ')}
                  className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                >
                  {asset.warnings[0]}
                </span>
              ) : null}
              {anchor && (
                <span className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    data-testid={'regen-' + scene.idx}
                    disabled={busy !== null}
                    onClick={() =>
                      void run('regen', () => api.visuals.regenerate({ ...controls, groupIndex: mappingInfo.group }))
                    }
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                  >
                    {t('visuals.regenerate')}
                  </button>
                  <button
                    type="button"
                    data-testid={'swap-' + scene.idx}
                    disabled={busy !== null}
                    onClick={() =>
                      void run('swap', () =>
                        api.visuals.swap({
                          ...controls,
                          groupIndex: mappingInfo.group,
                          source: asset?.source === 'ai' ? 'stock' : 'ai',
                        }),
                      )
                    }
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                  >
                    {t('visuals.swap')}
                  </button>
                  <button
                    type="button"
                    data-testid={'upload-' + scene.idx}
                    disabled={busy !== null}
                    onClick={() =>
                      void run('upload', () => api.visuals.upload({ ...controls, groupIndex: mappingInfo.group }))
                    }
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                  >
                    {t('visuals.upload')}
                  </button>
                  <button
                    type="button"
                    data-testid={'import-' + scene.idx}
                    disabled={busy !== null}
                    onClick={() =>
                      void run('import', () => api.visuals.importClip({ ...controls, groupIndex: mappingInfo.group }))
                    }
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                  >
                    {t('visuals.importClip')}
                  </button>
                  <button
                    type="button"
                    data-testid={'copy-' + scene.idx}
                    onClick={() => {
                      const text = copyPromptText(groupPrompt(scene.idx), settings);
                      void navigator.clipboard
                        .writeText(text)
                        .then(() => setMessage({ tone: 'ok', text: t('visuals.promptCopied') }))
                        .catch(() => setMessage({ tone: 'error', text: t('visuals.copyFailed') }));
                    }}
                    className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                  >
                    {t('visuals.copyPrompt')}
                  </button>
                  {asset && (
                    <button
                      type="button"
                      data-testid={'open-' + scene.idx}
                      onClick={() => void api.visuals.openAsset(asset.path)}
                      className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                    >
                      {t('visuals.open')}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
