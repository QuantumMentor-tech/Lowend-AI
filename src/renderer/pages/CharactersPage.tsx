import { useCallback, useEffect, useState } from 'react';
import type { CharacterStudioSnapshot, EntityAsset, EntityBundle, EntityScope } from '../../shared/characters';
import type { ScriptWorkspace } from '../features/script/useScriptWorkspace';
import { getApi } from '../lib/bridge';
import { t } from '../i18n';
import Button from '../components/Button';
import { Card, CardTitle, PageHeader } from '../components/Page';

type Busy = 'characters' | 'sheet' | 'place-sheet' | 'photo' | null;

export default function CharactersPage({ workspace }: { workspace: ScriptWorkspace }) {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<CharacterStudioSnapshot | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const cast = workspace.project.cast;
  const places = workspace.project.places;

  const load = useCallback(async () => {
    try {
      const next = await api.characters.snapshot({
        projectId: workspace.projectId,
        cast: cast.map((entity) => ({ name: entity.name, description: entity.description })),
        places: places.map((entity) => ({ name: entity.name, description: entity.description })),
      });
      setSnapshot(next);
    } catch {
      setSnapshot(null);
    }
  }, [api, workspace.projectId, cast, places]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshLater = () => {
    setTimeout(() => void load(), 1200);
    setTimeout(() => void load(), 4000);
  };

  const generate = async (bundle: EntityBundle, action: 'portraits' | 'sheet' | 'place-sheet') => {
    setBusy(action === 'portraits' ? 'characters' : action);
    setMessage(null);
    const result = await api.characters.generate({
      projectId: workspace.projectId,
      entityId: bundle.profile.id,
      action,
    });
    setBusy(null);
    if (!result.ok) {
      setMessage({ tone: 'error', text: result.error ?? t('characters.failed') });
      return;
    }
    setMessage({ tone: 'ok', text: t('characters.queued') });
    refreshLater();
  };

  const pick = async (bundle: EntityBundle, asset: EntityAsset) => {
    await api.characters.pick(bundle.profile.id, asset.id);
    setMessage({ tone: 'ok', text: t('characters.picked', { name: bundle.profile.name }) });
    await load();
  };

  const regenerate = async (asset: EntityAsset) => {
    setBusy('sheet');
    const result = await api.characters.regenerate(asset.id);
    setBusy(null);
    setMessage(
      result.ok
        ? { tone: 'ok', text: t('characters.regenerated') }
        : { tone: 'error', text: result.error?.message ?? t('characters.failed') },
    );
    await load();
  };

  const promote = async (bundle: EntityBundle, scope: EntityScope) => {
    const result = await api.characters.promote({
      profileId: bundle.profile.id,
      scope,
      seasonId: scope === 'season' ? workspace.projectId : null,
    });
    setMessage(
      result.ok
        ? { tone: 'ok', text: t('characters.promoted', { name: bundle.profile.name, scope }) }
        : { tone: 'error', text: result.error ?? t('characters.failed') },
    );
  };

  const setPhoto = async (bundle: EntityBundle) => {
    setBusy('photo');
    const result = await api.characters.setPhoto(bundle.profile.id);
    setBusy(null);
    if (!result.ok) setMessage({ tone: 'error', text: result.error?.message ?? t('characters.failed') });
    else if (result.value) setMessage({ tone: 'ok', text: t('characters.photoSet') });
    await load();
  };

  const assetGrid = (bundle: EntityBundle, filter: (asset: EntityAsset) => boolean, testPrefix: string) => (
    <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {bundle.assets.filter(filter).map((asset) => (
        <li
          key={asset.id}
          data-testid={testPrefix + '-' + asset.variant}
          className="rounded-lg border border-slate-200 p-1.5 text-[10px] dark:border-slate-800"
        >
          {asset.thumbDataUrl ? (
            <img
              src={asset.thumbDataUrl}
              alt={bundle.profile.name + ' ' + asset.variant}
              className="mb-1 h-24 w-full rounded object-cover"
            />
          ) : (
            <div className="mb-1 grid h-24 place-items-center rounded bg-slate-100 text-slate-400 dark:bg-slate-800">
              {t('characters.noPreview')}
            </div>
          )}
          <p className="truncate font-medium">{asset.variant}</p>
          <p className="truncate text-slate-400 dark:text-slate-500" title={asset.provider + ' / ' + asset.model}>
            {asset.provider} / {asset.model}
          </p>
          <div className="mt-1 flex gap-1">
            <button
              type="button"
              data-testid={'regen-' + testPrefix + '-' + asset.variant}
              disabled={busy !== null}
              onClick={() => void regenerate(asset)}
              className="rounded border border-slate-300 px-1 py-0.5 dark:border-slate-700"
            >
              {t('characters.regenerate')}
            </button>
            <button
              type="button"
              onClick={() => void api.characters.openAsset(asset.path)}
              className="rounded border border-slate-300 px-1 py-0.5 dark:border-slate-700"
            >
              {t('characters.open')}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );

  const entityBlock = (bundle: EntityBundle, kind: 'character' | 'place') => {
    const portraits = bundle.assets.filter((asset) => asset.kind === 'portrait');
    const faces = bundle.assets.filter((asset) => asset.kind === 'face');
    const views = bundle.assets.filter((asset) => asset.kind === 'view');
    const angles = bundle.assets.filter((asset) => asset.kind === 'place-sheet');
    const isPlace = kind === 'place';

    return (
      <li
        key={bundle.profile.id}
        data-testid={(isPlace ? 'place-' : 'character-') + bundle.profile.name}
        className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
      >
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-sm">{bundle.profile.name}</strong>
          <span className="text-[11px] text-slate-400 dark:text-slate-500">{bundle.profile.description}</span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
            {bundle.profile.scope}
          </span>
          {isPlace && bundle.profile.placeKind && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
              {bundle.profile.placeKind}
            </span>
          )}
        </div>

        <div className="mt-2 flex flex-wrap gap-2">
          {!isPlace && (
            <Button
              data-testid={'photo-' + bundle.profile.name}
              disabled={busy !== null}
              onClick={() => void setPhoto(bundle)}
            >
              {bundle.profile.photoPath ? t('characters.replacePhoto') : t('characters.addPhoto')}
            </Button>
          )}
          {isPlace ? (
            <Button
              variant="primary"
              data-testid={'generate-place-' + bundle.profile.name}
              disabled={busy !== null}
              onClick={() => void generate(bundle, 'place-sheet')}
            >
              {angles.length ? t('characters.regenerateAngles') : t('characters.generateAngles')}
            </Button>
          ) : (
            <>
              <Button
                variant="primary"
                data-testid={'generate-portraits-' + bundle.profile.name}
                disabled={busy !== null}
                onClick={() => void generate(bundle, 'portraits')}
              >
                {portraits.length ? t('characters.regeneratePortraits') : t('characters.generatePortraits')}
              </Button>
              <Button
                data-testid={'generate-sheet-' + bundle.profile.name}
                disabled={busy !== null || portraits.length === 0}
                onClick={() => void generate(bundle, 'sheet')}
              >
                {faces.length + views.length ? t('characters.regenerateSheet') : t('characters.generateSheet')}
              </Button>
            </>
          )}
          <span className="flex-1" />
          <Button data-testid={'promote-season-' + bundle.profile.name} onClick={() => void promote(bundle, 'season')}>
            {t('characters.promoteSeason')}
          </Button>
          <Button
            data-testid={'promote-library-' + bundle.profile.name}
            onClick={() => void promote(bundle, 'library')}
          >
            {t('characters.promoteLibrary')}
          </Button>
        </div>

        {!isPlace && portraits.length > 0 && (
          <div className="mt-2">
            <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('characters.candidates')}
            </p>
            <ul className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {portraits.map((asset) => (
                <li
                  key={asset.id}
                  data-testid={'candidate-' + bundle.profile.name + '-' + asset.variant}
                  className="rounded-lg border border-slate-200 p-1.5 text-[10px] dark:border-slate-800"
                >
                  {asset.thumbDataUrl ? (
                    <img
                      src={asset.thumbDataUrl}
                      alt={asset.variant}
                      className="mb-1 h-24 w-full rounded object-cover"
                    />
                  ) : (
                    <div className="mb-1 grid h-24 place-items-center rounded bg-slate-100 text-slate-400 dark:bg-slate-800">
                      {t('characters.noPreview')}
                    </div>
                  )}
                  <p className="truncate text-slate-400 dark:text-slate-500">
                    {asset.provider} / {asset.model}
                  </p>
                  <button
                    type="button"
                    data-testid={'pick-' + bundle.profile.name + '-' + asset.variant}
                    onClick={() => void pick(bundle, asset)}
                    className="mt-1 rounded border border-slate-300 px-1 py-0.5 dark:border-slate-700"
                  >
                    {t('characters.pick')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!isPlace && faces.length > 0 && (
          <>
            <p className="mt-3 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('characters.faces')}
            </p>
            {assetGrid(bundle, (asset) => asset.kind === 'face', 'face')}
          </>
        )}
        {!isPlace && views.length > 0 && (
          <>
            <p className="mt-3 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('characters.views')}
            </p>
            {assetGrid(bundle, (asset) => asset.kind === 'view', 'view')}
          </>
        )}
        {isPlace && angles.length > 0 && (
          <>
            <p className="mt-3 text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
              {t('characters.angles')}
            </p>
            {assetGrid(bundle, (asset) => asset.kind === 'place-sheet', 'angle')}
          </>
        )}
      </li>
    );
  };

  return (
    <div>
      <PageHeader title={t('characters.title')} lede={t('characters.lede')} />

      {message && (
        <p
          role="status"
          data-testid="characters-message"
          className={
            message.tone === 'ok'
              ? 'mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
          }
        >
          {message.text}
        </p>
      )}

      {snapshot && !snapshot.imageReady && (
        <p
          data-testid="characters-no-image"
          className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {t('characters.noImage')}
        </p>
      )}
      {snapshot && snapshot.imageReady && !snapshot.referenceReady && (
        <p
          data-testid="characters-no-reference"
          className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {t('characters.noReference')}
        </p>
      )}

      <div className="grid gap-4">
        <Card>
          <CardTitle>{t('characters.castTitle')}</CardTitle>
          {!snapshot || snapshot.characters.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" data-testid="characters-empty">
              {t('characters.empty')}
            </p>
          ) : (
            <ul className="mt-2 grid gap-3">{snapshot.characters.map((bundle) => entityBlock(bundle, 'character'))}</ul>
          )}
        </Card>

        <Card>
          <CardTitle>{t('characters.placesTitle')}</CardTitle>
          {!snapshot || snapshot.places.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t('characters.emptyPlaces')}</p>
          ) : (
            <ul className="mt-2 grid gap-3">{snapshot.places.map((bundle) => entityBlock(bundle, 'place'))}</ul>
          )}
        </Card>

        <Card>
          <CardTitle>{t('characters.contactSheet')}</CardTitle>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('characters.contactSheetHint')}</p>
          {!snapshot || snapshot.contactSheet.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" data-testid="contact-empty">
              {t('characters.contactEmpty')}
            </p>
          ) : (
            <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="contact-sheet">
              {snapshot.contactSheet.map((item) => (
                <li
                  key={item.sceneIdx + ':' + item.path}
                  className="rounded-lg border border-slate-200 p-1.5 text-[10px] dark:border-slate-800"
                >
                  {item.thumbDataUrl ? (
                    <img
                      src={item.thumbDataUrl}
                      alt={'scene ' + (item.sceneIdx + 1)}
                      className="mb-1 h-24 w-full rounded object-cover"
                    />
                  ) : (
                    <div className="mb-1 grid h-24 place-items-center rounded bg-slate-100 text-slate-400 dark:bg-slate-800">
                      {t('characters.noPreview')}
                    </div>
                  )}
                  <p className="font-medium">{t('board.scene', { n: item.sceneIdx + 1 })}</p>
                  <p className="truncate text-slate-400 dark:text-slate-500">
                    {item.provider} / {item.model}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
