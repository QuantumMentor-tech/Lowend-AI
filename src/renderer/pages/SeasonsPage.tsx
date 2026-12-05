// Seasons: one cast and one set of places shared by every episode. The page is a
// list on the left and a working detail on the right, because writing an episode
// is the only reason to be here. Character detection is a suggestion step: the
// user ticks names, nothing joins the cast on its own.
import { useCallback, useEffect, useState } from 'react';
import type { DetectedCharacter, SeasonDetail, SeasonSummary } from '../../shared/seasons';
import { parseScript } from '../../core/script';
import type { ScriptWorkspace } from '../features/script/useScriptWorkspace';
import { getApi } from '../lib/bridge';
import { t } from '../i18n';
import Button from '../components/Button';
import { Card, CardTitle, PageHeader } from '../components/Page';

const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500';
const SOURCE_LABEL: Record<DetectedCharacter['source'], string> = {
  declared: 'season.source.declared',
  dialogue: 'season.source.dialogue',
  mention: 'season.source.mention',
  inferred: 'season.source.inferred',
};

export default function SeasonsPage({ workspace }: { workspace: ScriptWorkspace }) {
  const api = getApi();
  const [list, setList] = useState<SeasonSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SeasonDetail | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [firstTitle, setFirstTitle] = useState('');
  const [firstScript, setFirstScript] = useState('');
  const [firstDetected, setFirstDetected] = useState<DetectedCharacter[] | null>(null);
  const [firstSelected, setFirstSelected] = useState<string[]>([]);
  const [castName, setCastName] = useState('');
  const [castDescription, setCastDescription] = useState('');
  const [episodeTitle, setEpisodeTitle] = useState('');
  const [episodeScript, setEpisodeScript] = useState('');
  const [detected, setDetected] = useState<DetectedCharacter[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const loadList = useCallback(async () => {
    try {
      setList(await api.seasons.list());
    } catch {
      setList([]);
    }
  }, [api]);

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        setDetail(await api.seasons.get(id));
      } catch {
        setDetail(null);
      }
    },
    [api],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [loadDetail, selectedId]);

  const create = async () => {
    if (!title.trim()) return;
    setBusy('create');
    setMessage(null);
    try {
      const season = await api.seasons.create({ title, description });
      let characters = (firstDetected ?? [])
        .filter((entry) => firstSelected.includes(entry.name))
        .map((entry) => ({ name: entry.name, description: entry.description }));
      if (firstScript.trim() && firstDetected === null) {
        const found = await api.seasons.detect({ script: firstScript });
        characters = found
          .filter((entry) => !entry.known && entry.source !== 'inferred')
          .map((entry) => ({ name: entry.name, description: entry.description }));
      }
      if (firstScript.trim()) {
        await api.seasons.nextEpisode({
          seasonId: season.id,
          title: firstTitle.trim() || 'Episode 1',
          script: firstScript,
          newCharacters: characters,
        });
      }
      setTitle('');
      setDescription('');
      setFirstTitle('');
      setFirstScript('');
      setFirstDetected(null);
      setFirstSelected([]);
      await loadList();
      setSelectedId(season.id);
      setMessage({ tone: 'ok', text: firstScript.trim() ? 'Season and first episode created.' : 'Season created.' });
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('season.failed') });
    } finally {
      setBusy(null);
    }
  };

  const detectFirst = async () => {
    if (!firstScript.trim()) {
      setMessage({ tone: 'error', text: t('season.emptyScript') });
      return;
    }
    setBusy('detect-first');
    setMessage(null);
    try {
      const found = await api.seasons.detect({ script: firstScript });
      setFirstDetected(found);
      setFirstSelected(
        found.filter((entry) => !entry.known && entry.source !== 'inferred').map((entry) => entry.name),
      );
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('season.failed') });
    } finally {
      setBusy(null);
    }
  };

  const removeSeason = async () => {
    if (!selectedId) return;
    setBusy('remove');
    await api.seasons.remove(selectedId);
    setSelectedId(null);
    await loadList();
    setBusy(null);
  };

  const addCast = async () => {
    if (!selectedId || !castName.trim()) return;
    setBusy('cast');
    const member = await api.seasons.addCast({ seasonId: selectedId, name: castName, description: castDescription });
    if (member) {
      setCastName('');
      setCastDescription('');
      await loadDetail(selectedId);
      await loadList();
    }
    setBusy(null);
  };

  const removeCast = async (id: string) => {
    if (!selectedId) return;
    await api.seasons.removeCast(id);
    await loadDetail(selectedId);
    await loadList();
  };

  const detect = async () => {
    if (!episodeScript.trim()) {
      setMessage({ tone: 'error', text: t('season.emptyScript') });
      return;
    }
    setBusy('detect');
    setMessage(null);
    try {
      const found = await api.seasons.detect({ seasonId: selectedId ?? undefined, script: episodeScript });
      setDetected(found);
      setSelected(found.filter((entry) => !entry.known && entry.source !== 'inferred').map((entry) => entry.name));
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('season.failed') });
    } finally {
      setBusy(null);
    }
  };

  const nextEpisode = async () => {
    if (!selectedId) return;
    setBusy('next');
    setMessage(null);
    try {
      const result = await api.seasons.nextEpisode({
        seasonId: selectedId,
        title: episodeTitle,
        script: episodeScript,
        newCharacters: (detected ?? [])
          .filter((entry) => selected.includes(entry.name))
          .map((entry) => ({ name: entry.name, description: entry.description })),
      });
      setEpisodeTitle('');
      setEpisodeScript('');
      setDetected(null);
      setSelected([]);
      await loadDetail(selectedId);
      await loadList();
      setMessage({ tone: 'ok', text: t('season.episodeSaved') });
      workspace.patchForm({ title: result.episode.title, script: result.episode.script });
      workspace.setView('create');
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('season.failed') });
    } finally {
      setBusy(null);
    }
  };

  const openEpisode = (script: string, episodeName: string) => {
    workspace.patchForm({ title: episodeName, script });
    workspace.setView('create');
  };

  const openTool = (script: string, episodeName: string, tool: 'trailer' | 'doodle' | 'hook' | 'rhyme') => {
    if (tool === 'hook') {
      workspace.patchForm({ title: episodeName, script });
      workspace.setView('create');
      return;
    }
    if (tool === 'rhyme') {
      workspace.patchForm({ title: episodeName, mode: 'rhyme' });
      workspace.setLyrics(script);
      workspace.setView('create');
      return;
    }
    const parsed = parseScript(script);
    workspace.loadScenes(parsed.scenes, episodeName);
    workspace.setView('build');
  };

  const toggle = (name: string) =>
    setSelected((prev) => (prev.includes(name) ? prev.filter((entry) => entry !== name) : [...prev, name]));

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={t('page.seasons.title')} lede={t('page.seasons.lede')} />
        <Button
          variant="primary"
          data-testid="season-new-button"
          onClick={() => {
            document.getElementById('season-new')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            document.getElementById('season-new-title')?.focus();
          }}
        >
          {t('season.new')}
        </Button>
      </div>

      {message && (
        <p
          role="status"
          data-testid="season-message"
          className={
            message.tone === 'ok'
              ? 'mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'mb-4 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
          }
        >
          {message.text}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="grid gap-4">
          <Card id="season-new">
            <CardTitle>{t('season.new')}</CardTitle>
            <label className={LABEL}>
              {t('season.title')}
              <input
                type="text"
                data-testid="season-new-title"
                className={FIELD}
                value={title}
                placeholder={t('season.titlePlaceholder')}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className={LABEL + ' mt-2'}>
              {t('season.description')}
              <input
                type="text"
                data-testid="season-new-description"
                className={FIELD}
                value={description}
                placeholder={t('season.descriptionPlaceholder')}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-[11px] uppercase tracking-wide text-slate-400">{t('season.firstEpisode')}</p>
              <label className={LABEL + ' mt-2'}>
                {t('season.episodeTitle')}
                <input
                  type="text"
                  data-testid="season-first-title"
                  className={FIELD}
                  value={firstTitle}
                  placeholder="Episode 1"
                  onChange={(e) => setFirstTitle(e.target.value)}
                />
              </label>
              <label className={LABEL + ' mt-2'}>
                {t('season.script')}
                <textarea
                  rows={7}
                  spellCheck={false}
                  data-testid="season-first-script"
                  className={FIELD + ' font-mono text-[13px] leading-relaxed'}
                  value={firstScript}
                  placeholder={t('season.scriptPlaceholder')}
                  onChange={(e) => {
                    setFirstScript(e.target.value);
                    setFirstDetected(null);
                  }}
                />
              </label>
              <div className="mt-2 flex justify-end">
                <Button
                  variant="ghost"
                  data-testid="season-first-detect"
                  disabled={busy !== null || !firstScript.trim()}
                  onClick={() => void detectFirst()}
                >
                  {t('season.findFirstCharacters')}
                </Button>
              </div>
              {firstDetected && (
                <div data-testid="season-first-detected" className="mt-2 grid gap-1 text-xs">
                  <p className="text-[11px] text-slate-400">{t('season.suggestionsHint')}</p>
                  {firstDetected.map((entry) => (
                    <div key={entry.name} className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          data-testid={`season-first-character-${entry.name}`}
                          checked={firstSelected.includes(entry.name)}
                          onChange={() =>
                            setFirstSelected((prev) =>
                              prev.includes(entry.name)
                                ? prev.filter((name) => name !== entry.name)
                                : [...prev, entry.name],
                            )
                          }
                        />
                        <span className="font-medium">{entry.name}</span>
                      </label>
                      <input
                        className={FIELD + ' min-w-40 flex-1'}
                        value={entry.description}
                        onChange={(e) =>
                          setFirstDetected((prev) =>
                            prev?.map((item) =>
                              item.name === entry.name ? { ...item, description: e.target.value } : item,
                            ) ?? null,
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-3 flex justify-end">
              <Button
                variant="primary"
                data-testid="season-create"
                disabled={busy !== null || !title.trim()}
                onClick={() => void create()}
              >
                {t('season.create')}
              </Button>
            </div>
          </Card>

          <Card>
            <CardTitle>{t('nav.seasons')}</CardTitle>
            {list.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400" data-testid="season-empty">
                {t('season.empty')}
              </p>
            ) : (
              <ul data-testid="season-list" className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {list.map((entry) => (
                  <li key={entry.season.id}>
                    <button
                      type="button"
                      data-testid={`season-item-${entry.season.id}`}
                      aria-pressed={selectedId === entry.season.id}
                      onClick={() => setSelectedId(entry.season.id)}
                      className={[
                        'w-full rounded-lg px-2 py-2 text-left text-sm',
                        selectedId === entry.season.id
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800',
                      ].join(' ')}
                    >
                      <span className="block truncate font-medium">{entry.season.title}</span>
                      <span className="block text-[11px] text-slate-400 dark:text-slate-500">
                        {t('season.counts', { cast: entry.castCount, episodes: entry.episodeCount })}
                      </span>
                    </button>
                    {selectedId === entry.season.id && detail && (
                      <ul data-testid="season-list-episodes" className="mt-1 space-y-1 pl-3">
                        {detail.episodes.map((episode) => {
                          const scenes = parseScript(episode.script).scenes.length;
                          return (
                            <li key={episode.id}>
                              <button
                                type="button"
                                onClick={() => openEpisode(episode.script, episode.title)}
                                className="w-full rounded px-2 py-1 text-left text-[11px] text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span className="truncate">
                                    {episode.number}. {episode.title || t('season.episodeTitle')}
                                  </span>
                                  <span className="shrink-0 text-emerald-600 dark:text-emerald-300">
                                    {scenes > 0 ? `${scenes} scenes` : t('season.draft')}
                                  </span>
                                </span>
                                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <span
                                    className="block h-full bg-emerald-500"
                                    style={{ width: scenes > 0 ? '100%' : '0%' }}
                                  />
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {!detail ? (
          <Card>
            <p className="text-sm text-slate-500 dark:text-slate-400">{t('season.empty')}</p>
          </Card>
        ) : (
          <div className="grid gap-4" data-testid="season-detail">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle>{detail.season.title}</CardTitle>
                  {detail.season.description && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{detail.season.description}</p>
                  )}
                </div>
                <Button variant="danger" data-testid="season-remove" onClick={() => void removeSeason()}>
                  {t('season.remove')}
                </Button>
              </div>

              <div className="mt-4">
                <CardTitle>{t('season.cast')}</CardTitle>
                <p className="mt-1 text-[11px] text-slate-400">{t('season.referenceHint')}</p>
                {detail.cast.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('season.castEmpty')}</p>
                ) : (
                  <ul
                    data-testid="season-cast"
                    className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800"
                  >
                    {detail.cast.map((member) => (
                      <li
                        key={member.id}
                        data-testid={`season-cast-item-${member.id}`}
                        className="flex flex-wrap items-center gap-2 py-2"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">{member.name}</span>
                        <span className="min-w-0 flex-1 truncate text-slate-500 dark:text-slate-400">
                          {member.description}
                        </span>
                        <button
                          type="button"
                          data-testid={`season-remove-cast-${member.id}`}
                          onClick={() => void removeCast(member.id)}
                          className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                        >
                          {t('season.removeCast')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className={LABEL}>
                    {t('season.name')}
                    <input
                      type="text"
                      data-testid="season-cast-name"
                      className={FIELD + ' w-40'}
                      value={castName}
                      onChange={(e) => setCastName(e.target.value)}
                    />
                  </label>
                  <label className={LABEL}>
                    {t('season.castDescription')}
                    <input
                      type="text"
                      data-testid="season-cast-description"
                      className={FIELD + ' w-64'}
                      value={castDescription}
                      onChange={(e) => setCastDescription(e.target.value)}
                    />
                  </label>
                  <Button
                    data-testid="season-cast-add"
                    disabled={busy !== null || !castName.trim()}
                    onClick={() => void addCast()}
                  >
                    {t('season.add')}
                  </Button>
                </div>
              </div>
            </Card>

            <Card>
              <CardTitle>{t('season.next')}</CardTitle>
              <label className={LABEL + ' mt-2'}>
                {t('season.episodeTitle')}
                <input
                  type="text"
                  data-testid="season-episode-title"
                  className={FIELD}
                  value={episodeTitle}
                  onChange={(e) => setEpisodeTitle(e.target.value)}
                />
              </label>
              <label className={LABEL + ' mt-2'}>
                {t('season.script')}
                <textarea
                  rows={10}
                  spellCheck={false}
                  data-testid="season-episode-script"
                  className={FIELD + ' font-mono text-[13px] leading-relaxed'}
                  value={episodeScript}
                  placeholder={t('season.scriptPlaceholder')}
                  onChange={(e) => {
                    setEpisodeScript(e.target.value);
                    setDetected(null);
                  }}
                />
              </label>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button data-testid="season-detect" disabled={busy !== null} onClick={() => void detect()}>
                  {t('season.detect')}
                </Button>
                <span className="flex-1" />
                <Button
                  variant="primary"
                  data-testid="season-next"
                  disabled={busy !== null || !episodeScript.trim()}
                  onClick={() => void nextEpisode()}
                >
                  {t('season.addSelected', { count: selected.length })}
                </Button>
              </div>

              {detected && (
                <div
                  data-testid="season-detected"
                  className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800"
                >
                  <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    {t('season.detected')}
                  </p>
                  {detected.length === 0 ? (
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('season.castEmpty')}</p>
                  ) : (
                    <>
                      <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                        {t('season.suggestionsHint')}
                      </p>
                      <ul className="mt-2 grid gap-1 text-xs">
                        {detected.map((entry) => (
                          <li key={entry.name} className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                data-testid={`season-detect-item-${entry.name}`}
                                checked={selected.includes(entry.name)}
                                onChange={() => toggle(entry.name)}
                              />
                              <span className="font-medium text-slate-700 dark:text-slate-200">{entry.name}</span>
                            </label>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {t(SOURCE_LABEL[entry.source])}
                            </span>
                            {entry.known && (
                              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                                {t('season.known')}
                              </span>
                            )}
                            {entry.description && (
                              <span className="min-w-0 flex-1 truncate text-slate-400 dark:text-slate-500">
                                {entry.description}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </Card>

            <Card>
              <CardTitle>{t('season.episodes')}</CardTitle>
              {detail.episodes.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{t('season.episodesEmpty')}</p>
              ) : (
                <ol className="mt-2 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {detail.episodes.map((episode) => {
                    const sceneCount = parseScript(episode.script).scenes.length;
                    return (
                    <li
                      key={episode.id}
                      data-testid={`season-episode-${episode.id}`}
                      className="flex flex-wrap items-center gap-2 py-2"
                    >
                      <span className="text-slate-400 dark:text-slate-500">{episode.number}.</span>
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-700 dark:text-slate-200">
                        {episode.title || t('season.episodeTitle')}
                      </span>
                      <span
                        data-testid={`season-episode-status-${episode.id}`}
                        data-status={sceneCount > 0 ? 'ready' : 'draft'}
                        className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                      >
                        {sceneCount > 0 ? t('season.scriptReady') : t('season.empty')}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {t('season.scenes', { count: sceneCount })}
                      </span>
                      <button
                        type="button"
                        data-testid={`season-open-${episode.id}`}
                        onClick={() => openEpisode(episode.script, episode.title)}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                      >
                        {t('season.open')}
                      </button>
                      <button
                        type="button"
                        data-testid={`season-trailer-${episode.id}`}
                        onClick={() => openTool(episode.script, episode.title, 'trailer')}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                      >
                        {t('format.trailer.title')}
                      </button>
                      <button
                        type="button"
                        data-testid={`season-hook-${episode.id}`}
                        onClick={() => openTool(episode.script, episode.title, 'hook')}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                      >
                        {t('hook.check')}
                      </button>
                      <button
                        type="button"
                        data-testid={`season-rhyme-${episode.id}`}
                        onClick={() => openTool(episode.script, episode.title, 'rhyme')}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                      >
                        {t('format.rhyme.title')}
                      </button>
                      <button
                        type="button"
                        data-testid={`season-doodle-${episode.id}`}
                        onClick={() => openTool(episode.script, episode.title, 'doodle')}
                        className="rounded border border-slate-300 px-1.5 py-0.5 text-[11px] dark:border-slate-700"
                      >
                        {t('format.doodle.title')}
                      </button>
                    </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
