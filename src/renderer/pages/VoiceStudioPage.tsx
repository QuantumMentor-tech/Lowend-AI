import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CatalogView,
  NarrationSettings,
  SceneAudioInfo,
  VoiceInfo,
  VoiceSuggestion,
} from '../../shared/providers';
import { suggestVoicesFor } from '../../core/narration/voices';
import { NARRATION_TEMPLATES } from '../../core/narration/templates';
import type { ScriptWorkspace } from '../features/script/useScriptWorkspace';
import type { SettingsController } from '../hooks/useSettings';
import DubbingPanel from '../features/narration/DubbingPanel';
import { DEFAULT_NARRATION, DEFAULT_WHISPER } from '../../core/settings/schema';
import { getApi } from '../lib/bridge';
import { formatDuration, t } from '../i18n';
import Button from '../components/Button';
import { Card, CardTitle, DetailsSection, PageHeader } from '../components/Page';

interface VoicePoolEntry {
  provider: string;
  label: string;
  voices: VoiceInfo[];
}

const FIELD =
  'mt-1 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-text-muted';

function voiceValue(provider: string, voice: string): string {
  return provider + '|' + voice;
}

function parseVoiceValue(value: string): { provider: string; voice: string } {
  const [provider, ...rest] = value.split('|');
  return { provider: provider || 'edge', voice: rest.join('|') };
}

export default function VoiceStudioPage({
  workspace,
  controller,
}: {
  workspace: ScriptWorkspace;
  controller: SettingsController;
}) {
  const api = getApi();
  const settings = controller.state?.settings;
  const narration: NarrationSettings = settings?.narration ?? DEFAULT_NARRATION;
  const whisper = settings?.whisper ?? DEFAULT_WHISPER;

  const [catalog, setCatalog] = useState<CatalogView | null>(null);
  const [audio, setAudio] = useState<SceneAudioInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const auditionPlayer = useRef<HTMLAudioElement>(null);
  const [hasAudition, setHasAudition] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [perUseVoiceConsent, setPerUseVoiceConsent] = useState(false);
  const firstRunConsentAccepted = Boolean(settings?.voiceCloningConsent?.firstRunAccepted);

  useEffect(() => {
    let mounted = true;
    api.ai
      .catalog()
      .then((next) => {
        if (mounted) setCatalog(next);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [api]);

  const reloadAudio = useCallback(async () => {
    try {
      setAudio(await api.narration.scenes(workspace.projectId));
    } catch {
      setAudio([]);
    }
  }, [api, workspace.projectId]);

  useEffect(() => {
    void reloadAudio();
  }, [reloadAudio]);

  const pool = useMemo<VoicePoolEntry[]>(() => {
    if (!catalog) return [];
    return Object.entries(catalog.catalog.providers)
      .filter(([, provider]) => Array.isArray(provider.voices) && provider.voices.length > 0 && provider.enabled)
      .map(([id, provider]) => ({ provider: id, label: provider.label, voices: provider.voices ?? [] }));
  }, [catalog]);

  const allVoices = useMemo(
    () => pool.flatMap((entry) => entry.voices.map((voice) => ({ provider: entry.provider, voice }))),
    [pool],
  );

  const cast = workspace.project.cast;
  const scenes = useMemo(
    () =>
      workspace.project.scenes.map((scene) => ({
        idx: scene.idx,
        chapter: scene.chapter,
        narration: scene.narration,
        dialogue: scene.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
      })),
    [workspace.project.scenes],
  );

  const save = (patch: Partial<NarrationSettings>) => {
    void controller.update({ narration: { ...narration, ...patch } });
  };

  const audition = async (provider: string, voice: string, speed: number) => {
    setBusy('audition');
    setMessage(null);
    try {
      const result = await api.narration.audition({ provider, voice, speed });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('voice.auditionFailed') });
        return;
      }
      setMessage({
        tone: 'ok',
        text: t('voice.auditionOk', { seconds: result.durationSec.toFixed(1) }),
      });
      try {
        const player = auditionPlayer.current;
        if (player) {
          player.src = 'data:' + result.mime + ';base64,' + result.dataBase64;
          setHasAudition(true);
          await player.play();
        }
      } catch {
        /* playback is best effort (jsdom, headless) */
      }
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('voice.auditionFailed') });
    } finally {
      setBusy(null);
    }
  };

  const render = async () => {
    if (scenes.length === 0) {
      setMessage({ tone: 'error', text: t('voice.needStoryboard') });
      return;
    }
    setBusy('render');
    setMessage(null);
    const result = await api.narration.render({ projectId: workspace.projectId, scenes, settings: narration });
    setBusy(null);
    setMessage(
      result.ok
        ? { tone: 'ok', text: t('voice.queued', { count: scenes.length }) }
        : { tone: 'error', text: result.error ?? t('voice.renderFailed') },
    );
    if (result.ok) setTimeout(() => void reloadAudio(), 1500);
  };

  const exportCaptions = async () => {
    setBusy('captions');
    setMessage(null);
    const result = await api.narration.exportCaptions({ projectId: workspace.projectId, scenes: audio });
    setBusy(null);
    setMessage(
      result.ok
        ? { tone: 'ok', text: t('voice.captionsQueued') }
        : { tone: 'error', text: result.error ?? t('voice.captionsFailed') },
    );
  };

  const options = (current: { provider: string; voice: string } | null) => {
    const list = allVoices.map((entry) => ({
      value: voiceValue(entry.provider, entry.voice.id),
      label: entry.voice.label + ' — ' + entry.provider,
    }));
    const currentValue = current ? voiceValue(current.provider, current.voice) : '';
    if (currentValue && !list.some((option) => option.value === currentValue)) {
      list.unshift({ value: currentValue, label: currentValue });
    }
    return list;
  };

  return (
    <div>
      <PageHeader title={t('voice.title')} lede={t('voice.lede')} />

      {message && (
        <p
          role="status"
          data-testid="voice-message"
          className={
            message.tone === 'ok'
              ? 'mb-4 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
              : 'mb-4 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
          }
        >
          {message.text}
        </p>
      )}

      <div className="studio-voice">
        <Card>
          <CardTitle>{t('voice.narrationStyle')}</CardTitle>
          <div className="mt-2 flex flex-wrap gap-2">
            {NARRATION_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                data-testid={'template-' + template.id}
                onClick={() => save({ storyteller: template.voice, templateId: template.id })}
                className={
                  narration.templateId === template.id
                    ? 'rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-contrast'
                    : 'rounded-full border border-border px-3 py-1.5 text-xs text-text-muted hover:bg-surface-raised dark:border-border dark:text-text-muted dark:hover:bg-surface-raised'
                }
              >
                {t('narration.template.' + template.id)}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('voice.mode')}>
            {(['one', 'per-character'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={'mode-' + mode}
                aria-pressed={narration.mode === mode}
                onClick={() => save({ mode })}
                className={
                  narration.mode === mode
                    ? 'rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-contrast'
                    : 'rounded-lg border border-border px-3 py-1.5 text-xs text-text-muted dark:border-border dark:text-text-muted'
                }
              >
                {t('voice.mode.' + mode)}
              </button>
            ))}
          </div>
        </Card>

        <Card>
          <div className="studio-section-header"><CardTitle>{t('voice.storyteller')}</CardTitle></div>
          <div className="mt-2 grid gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <label className={LABEL}>
              {t('voice.voice')}
              <select
                data-testid="storyteller-voice"
                className={FIELD}
                value={voiceValue(narration.storyteller.provider, narration.storyteller.voice)}
                onChange={(e) => {
                  const picked = parseVoiceValue(e.target.value);
                  save({ storyteller: { ...narration.storyteller, ...picked }, templateId: null });
                }}
              >
                {options(narration.storyteller).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className={LABEL}>
              {t('voice.speed')}: {narration.storyteller.speed.toFixed(2)}×
              <input
                type="range"
                data-testid="storyteller-speed"
                min={0.5}
                max={2}
                step={0.05}
                value={narration.storyteller.speed}
                onChange={(e) => save({ storyteller: { ...narration.storyteller, speed: Number(e.target.value) } })}
                className="mt-2"
              />
            </label>

            <div className="flex gap-2">
              <Button
                variant="primary"
                data-testid="audition-storyteller"
                disabled={busy !== null}
                onClick={() =>
                  void audition(
                    narration.storyteller.provider,
                    narration.storyteller.voice,
                    narration.storyteller.speed,
                  )
                }
              >
                {t('voice.audition')}
              </Button>
            </div>
          </div>

          <div className="mt-3 rounded-lg border border-border bg-background p-3">
            <p className="text-caption font-medium">Voice preview</p>
            {!hasAudition && <p className="mt-1 text-caption text-text-muted">Audition a voice to hear it here.</p>}
            <audio className="mt-2 w-full" ref={auditionPlayer} hidden={!hasAudition} controls aria-label="Voice preview" />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              {t('voice.fallback')}
              <select
                data-testid="fallback-voice"
                className={FIELD}
                value={narration.fallback ? voiceValue(narration.fallback.provider, narration.fallback.voice) : ''}
                onChange={(e) => {
                  if (!e.target.value) {
                    save({ fallback: null });
                    return;
                  }
                  const picked = parseVoiceValue(e.target.value);
                  save({ fallback: { ...picked, speed: 1 } });
                }}
              >
                <option value="">{t('voice.noFallback')}</option>
                {options(narration.fallback).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="self-end text-[11px] text-text-muted">{t('voice.fallbackHint')}</p>
          </div>
        </Card>

        {narration.mode === 'per-character' && (
          <Card className="studio-span">
            <CardTitle>{t('voice.characters')}</CardTitle>
            {cast.length === 0 ? (
              <p className="mt-2 text-xs text-text-muted">{t('voice.noCast')}</p>
            ) : (
              <ul className="mt-2 grid gap-3">
                {cast.map((character) => {
                  const suggestions: VoiceSuggestion[] = suggestVoicesFor(
                    { name: character.name, description: character.description },
                    pool,
                    3,
                  );
                  const saved = narration.characters[character.name];
                  return (
                    <li
                      key={character.id}
                      data-testid={'character-' + character.name}
                      className="rounded-lg border border-border p-3 dark:border-border"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{character.name}</span>
                        <span className="text-[11px] text-text-muted">{character.description}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {suggestions.map((suggestion, index) => (
                          <button
                            key={suggestion.provider + suggestion.voice}
                            type="button"
                            data-testid={'suggest-' + character.name + '-' + index}
                            title={suggestion.reason}
                            onClick={() =>
                              save({
                                characters: {
                                  ...narration.characters,
                                  [character.name]: { provider: suggestion.provider, voice: suggestion.voice },
                                },
                              })
                            }
                            className={
                              saved?.voice === suggestion.voice && saved?.provider === suggestion.provider
                                ? 'rounded-full bg-primary/100 px-2.5 py-1 text-[11px] text-white'
                                : 'rounded-full bg-surface-raised px-2.5 py-1 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted'
                            }
                          >
                            {index === 0 ? '★ ' : ''}
                            {suggestion.label}
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        <label className={LABEL + ' flex-1'}>
                          {t('voice.voice')}
                          <select
                            data-testid={'character-voice-' + character.name}
                            className={FIELD}
                            value={saved ? voiceValue(saved.provider, saved.voice) : ''}
                            onChange={(e) => {
                              if (!e.target.value) {
                                const characters = { ...narration.characters };
                                delete characters[character.name];
                                save({ characters });
                                return;
                              }
                              const picked = parseVoiceValue(e.target.value);
                              save({
                                characters: {
                                  ...narration.characters,
                                  [character.name]: { provider: picked.provider, voice: picked.voice },
                                },
                              });
                            }}
                          >
                            <option value="">{t('voice.useStoryteller')}</option>
                            {options(saved ?? null).map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <Button
                          data-testid={'audition-' + character.name}
                          disabled={busy !== null || !saved}
                          onClick={() => saved && void audition(saved.provider, saved.voice, saved.speed ?? 1)}
                        >
                          {t('voice.audition')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}

        <Card>
          <CardTitle>{t('voice.captions')}</CardTitle>
          <p className="mt-1 text-xs text-text-muted">{t('voice.captionsHint')}</p>
          <p className="mt-1 text-xs text-text-muted">
            {t(whisper.binPath && whisper.modelPath ? 'voice.captionFilesReady' : 'voice.captionFilesOptional')}
          </p>
          <DetailsSection label={t('voice.captionSetup')} className="mt-3" testId="voice-caption-setup">
            <div className="grid gap-3 sm:grid-cols-2">
            <div className={LABEL}>
              {t('voice.whisperBin')}
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  data-testid="whisper-bin"
                  className={FIELD}
                  value={whisper.binPath}
                  placeholder="C:\\tools\\whisper\\whisper-cli.exe"
                  readOnly
                />
                <Button variant="ghost" onClick={() => void getApi().settings.chooseWhisperFile('bin')}>
                  {t('voice.browse')}
                </Button>
              </div>
            </div>
            <div className={LABEL}>
              {t('voice.whisperModel')}
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  data-testid="whisper-model"
                  className={FIELD}
                  value={whisper.modelPath}
                  placeholder="C:\\tools\\whisper\\ggml-base.en.bin"
                  readOnly
                />
                <Button variant="ghost" onClick={() => void getApi().settings.chooseWhisperFile('model')}>
                  {t('voice.browse')}
                </Button>
              </div>
            </div>
            </div>
          </DetailsSection>
        </Card>

        <Card className="studio-span">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('voice.render')}</CardTitle>
            <div className="flex gap-2">
              <Button
                variant="primary"
                data-testid="render-narration"
                disabled={busy !== null}
                onClick={() => void render()}
              >
                {busy === 'render' ? t('voice.rendering') : t('voice.render')}
              </Button>
              <Button
                data-testid="export-captions"
                disabled={busy !== null || audio.length === 0}
                onClick={() => void exportCaptions()}
              >
                {t('voice.exportCaptions')}
              </Button>
            </div>
          </div>

          {audio.length === 0 ? (
            <p className="mt-2 text-xs text-text-muted" data-testid="voice-no-audio">
              {t('voice.noAudio')}
            </p>
          ) : (
            <ul className="mt-3 grid gap-1.5">
              {audio.map((scene) => (
                <li key={scene.sceneIdx} data-testid="voice-scene" className="flex items-center gap-3 text-xs">
                  <span className="w-16 text-text-muted">
                    {t('board.scene', { n: scene.sceneIdx + 1 })}
                  </span>
                  <span className="font-mono tabular-nums">{formatDuration(scene.durationSec)}</span>
                  <span className="flex-1 truncate text-text-muted">
                    {scene.segments.length} segments · {scene.voiceMode}
                  </span>
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline dark:text-primary"
                    onClick={() => {
                      const first = scene.segments[0];
                      if (first) void audition(first.provider, first.voice, 1);
                    }}
                  >
                    {t('voice.audition')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="studio-span" data-testid="voice-cloning-consent-card">
          <CardTitle>Voice Cloning &amp; Likeness Consent</CardTitle>
          <p className="mt-1 text-xs text-text-muted">
            Before cloning or synthesizing a custom voice, confirm you hold explicit rights and consent from the voice
            owner.
          </p>
          <div className="mt-2.5 space-y-2 text-xs">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                data-testid="voice-cloning-first-run-checkbox"
                checked={firstRunConsentAccepted}
                onChange={(e) =>
                  void controller.update({
                    voiceCloningConsent: {
                      firstRunAccepted: e.target.checked,
                      acceptedAt: e.target.checked ? Date.now() : null,
                    },
                  })
                }
              />
              <span>
                <strong>First-run consent:</strong> I will only clone or synthesize voices I own or have documented
                permission to use.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                data-testid="voice-cloning-per-use-checkbox"
                checked={perUseVoiceConsent}
                onChange={(e) => setPerUseVoiceConsent(e.target.checked)}
              />
              <span>
                <strong>Per-use confirmation:</strong> I confirm I have consent for the voice samples used in this
                session.
              </span>
            </label>
          </div>
          {(!firstRunConsentAccepted || !perUseVoiceConsent) && (
            <p data-testid="voice-cloning-consent-warning" className="mt-2 text-[11px] text-warning">
              Accept both first-run and per-use voice consent before using custom voice cloning.
            </p>
          )}
        </Card>
        <DubbingPanel narratorVoice={settings?.narration.storyteller.voice ?? ''} />
      </div>
    </div>
  );
}
