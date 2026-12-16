import { useEffect, useState } from 'react';
import type { AppSettings, Language, Theme, ToggleStyle } from '../../shared/types';
import { LANGUAGES, THEMES } from '../../shared/types';
import { DEFAULT_APPEARANCE } from '../../core/settings/schema';
import { isContrastReadable } from '../../core/settings/contrast';
import type { HardwareReport } from '../../shared/setup';
import type { RenderProbe } from '../../shared/timeline';
import { t } from '../i18n';
import type { SettingsController } from '../hooks/useSettings';
import { Card, CardTitle, PageHeader } from '../components/Page';
import Button from '../components/Button';
import { Icon } from '../components/Icon';
import ApiKeysPanel from '../features/ApiKeysPanel';
import CostLedgerPanel from '../features/ai/CostLedgerPanel';
import StoragePanel from '../features/storage/StoragePanel';
import StockKeysPanel from '../features/StockKeysPanel';
import LicensesPanel from '../features/LicensesPanel';
import LegalPages from './LegalPages';
import { defaultSettings, normalizeSettings } from '../../core/settings/schema';
import { validateSettings } from '../../core/settings/validate';
import { getApi } from '../lib/bridge';
import { readReducedMotion, setReducedMotion } from '../lib/motion';

const DRAFT_KEY = 'lowend.settings.draft.v1';

function draftStore(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-text-muted';
const RANGE = 'mt-1 w-full accent-primary';

function recommended(base: AppSettings, hardware: HardwareReport | null): AppSettings {
  const next = structuredClone(base);
  if (!hardware) return next;
  if (hardware.class === 'gpu16') {
    next.render.resolution = '2160p';
    next.render.encoder = 'gpu';
    next.images.width = 1344;
    next.images.height = 768;
    next.videoScenes.width = 1024;
    next.videoScenes.height = 576;
    next.audio.voiceDevice = 'gpu';
  } else if (hardware.class === 'gpu8') {
    next.render.resolution = '1080p';
    next.render.encoder = 'gpu';
    next.images.width = 1024;
    next.images.height = 576;
    next.videoScenes.width = 768;
    next.videoScenes.height = 432;
    next.audio.voiceDevice = 'gpu';
  } else {
    next.render.resolution = '720p';
    next.render.encoder = hardware.class === 'gpu4' ? 'gpu' : 'cpu';
    next.images.width = 768;
    next.images.height = 432;
    next.videoScenes.width = 640;
    next.videoScenes.height = 360;
    next.audio.voiceDevice = 'cpu';
  }
  return next;
}

export default function SettingsPage({ controller }: { controller: SettingsController }) {
  const [reduceMotion, setReduceMotion] = useState(readReducedMotion);
  const { state, update, openOutputDir } = controller;
  const api = getApi();
  const settings = state?.settings;
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [message, setMessage] = useState('');
  const [hardware, setHardware] = useState<HardwareReport | null>(null);
  const [probe, setProbe] = useState<RenderProbe | null>(null);

  useEffect(() => {
    if (!settings || draft) return;
    let initial = settings;
    try {
      const stored = draftStore()?.getItem(DRAFT_KEY);
      if (stored) initial = normalizeSettings(JSON.parse(stored), settings.outputDir);
    } catch {
      /* ignore a corrupt draft */
    }
    setDraft(initial);
  }, [settings, draft]);

  useEffect(() => {
    if (!draft) return;
    draftStore()?.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft]);

  useEffect(() => {
    void api.setup
      .snapshot()
      .then((snapshot) => setHardware(snapshot.hardware))
      .catch(() => undefined);
    void api.render
      .probe()
      .then(setProbe)
      .catch(() => setProbe(null));
  }, [api]);

  if (!draft) {
    return (
      <div>
        <PageHeader title={t('settings.title')} lede={t('settings.lede')} />
        <p className="text-sm text-text-muted">Loading settings…</p>
      </div>
    );
  }

  const errors = validateSettings(draft);
  const patch = (next: Partial<AppSettings>) => setDraft((current) => (current ? { ...current, ...next } : current));
  const patchRender = (next: Partial<AppSettings['render']>) =>
    setDraft((current) => (current ? { ...current, render: { ...current.render, ...next } } : current));
  const patchImages = (next: Partial<AppSettings['images']>) =>
    setDraft((current) => (current ? { ...current, images: { ...current.images, ...next } } : current));
  const patchVideo = (next: Partial<AppSettings['videoScenes']>) =>
    setDraft((current) => (current ? { ...current, videoScenes: { ...current.videoScenes, ...next } } : current));
  const patchAudio = (next: Partial<AppSettings['audio']>) =>
    setDraft((current) => (current ? { ...current, audio: { ...current.audio, ...next } } : current));
  const patchDefaults = (next: Partial<AppSettings['videoDefaults']>) =>
    setDraft((current) => (current ? { ...current, videoDefaults: { ...current.videoDefaults, ...next } } : current));
  const appearance = draft.appearance ?? DEFAULT_APPEARANCE;
  const contrastCheck = isContrastReadable(appearance.backgroundColor, appearance.textColor);
  const patchAppearance = (next: Partial<NonNullable<AppSettings['appearance']>>) =>
    setDraft((current) =>
      current
        ? { ...current, appearance: { ...(current.appearance ?? DEFAULT_APPEARANCE), ...next } }
        : current,
    );

  const save = async () => {
    if (errors.length) {
      setMessage(errors.join(' '));
      return;
    }
    try {
      await update(draft);
      draftStore()?.removeItem(DRAFT_KEY);
      setMessage('Saved. New jobs will use these settings; running jobs are unchanged.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const pick = async (kind: 'image-workflow' | 'video-workflow' | 'title-font', target: 'images' | 'video' | 'render') => {
    const result = await api.settings.chooseFile(kind);
    if (!result.ok || !result.path) return;
    if (target === 'images') patchImages({ workflow: result.path });
    else if (target === 'video') patchVideo({ workflow: result.path });
    else patchRender({ titleFontPath: result.path });
  };

  return (
    <div className="pb-16">
      <PageHeader title={t('settings.title')} lede={t('settings.lede')} />
      <nav aria-label="Settings sections" className="mb-3 flex flex-wrap gap-1 border-b border-border pb-2">
        {[
          ['appearance', 'Appearance'],
          ['accessibility', 'Accessibility'],
          ['storage', 'Storage'],
          ['video', 'Video'],
          ['audio', 'Audio'],
          ['accounts', 'API keys'],
          ['privacy', 'Privacy'],
        ].map(([id, label]) => (
          <Button key={id} variant="ghost" onClick={() => {
            const target = document.getElementById(`settings-section-${id}`);
            target?.focus({ preventScroll: true });
            target?.scrollIntoView({ block: 'start' });
          }}>{label}</Button>
        ))}
      </nav>
      <div
        data-testid="settings-apply-notice"
        className="sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-4 py-3 text-xs text-text-muted shadow-raised">
        <span>
          Changes apply to <strong>new jobs only</strong>. Drafts autosave locally, but nothing changes until you press Save.
        </span>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void api.settings.exportSettings().then((r) => setMessage(r.ok ? `Exported to ${r.path}` : r.error ?? 'Export failed.'))}>
            Export settings
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              void api.settings.importSettings().then((r) => {
                if (r.ok && r.settings) {
                  setDraft(r.settings.settings);
                  setMessage('Settings imported.');
                } else if (!r.canceled) setMessage(r.error ?? 'Import failed.');
              })
            }
          >
            Import settings
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setDraft(recommended(defaultSettings(draft.outputDir), hardware));
              setMessage('Draft reset to recommended values. Press Save to apply.');
            }}
          >
            Reset to recommended
          </Button>
          <Button
            onClick={() => {
              setDraft(recommended(draft, hardware));
              setMessage('Auto-tune drafted for this PC. Press Save to apply.');
            }}
            variant="ghost"
          >
            Auto-tune for this PC
          </Button>
          <Button variant="primary" data-testid="settings-save" onClick={() => void save()} disabled={errors.length > 0}>
            Save
          </Button>
        </div>
      </div>

      {message && (
        <p role="status" className="mb-4 rounded-lg border border-border bg-white px-3 py-2 text-xs dark:border-border dark:bg-surface">
          {message}
        </p>
      )}
      {errors.length > 0 && (
        <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger dark:border-danger/40 dark:bg-danger/20 dark:text-danger">
          {errors.join(' · ')}
        </p>
      )}

      <div className="grid gap-4">
        <section tabIndex={-1} id="settings-section-appearance" className="scroll-mt-32">
        <Card>
          <CardTitle>Appearance &amp; Contrast</CardTitle>
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <label className="text-xs font-medium">
              Background colour
              <input
                type="text"
                aria-label="Background colour"
                className={`${FIELD} mt-1 font-mono`}
                value={appearance.backgroundColor}
                onChange={(e) => patchAppearance({ backgroundColor: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium">
              Text colour
              <input
                type="text"
                aria-label="Text colour"
                className={`${FIELD} mt-1 font-mono`}
                value={appearance.textColor}
                onChange={(e) => patchAppearance({ textColor: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium">
              Accent colour
              <input
                type="text"
                aria-label="Accent colour"
                className={`${FIELD} mt-1 font-mono`}
                value={appearance.accentColor}
                onChange={(e) => patchAppearance({ accentColor: e.target.value })}
              />
            </label>
            <label className="text-xs font-medium">
              Toggle style
              <select
                aria-label="Toggle style"
                className={`${FIELD} mt-1`}
                value={appearance.toggleStyle}
                onChange={(e) => patchAppearance({ toggleStyle: e.target.value as ToggleStyle })}
              >
                <option value="pill">Pill</option>
                <option value="square">Square</option>
                <option value="compact">Compact</option>
              </select>
            </label>
          </div>
          <p
            data-testid="appearance-contrast-status"
            className={`mt-2 text-xs ${contrastCheck.ok ? 'text-success' : 'text-danger'}`}
          >
            {contrastCheck.message}
          </p>
        </Card>
        </section>

        <Card>
          <CardTitle>Look and folders</CardTitle>
          <div className="mt-3 flex flex-wrap items-start gap-8">
            <div>
              <div className="mb-1.5 text-[11px] uppercase tracking-wide text-text-muted">Theme</div>
              <div className="inline-flex rounded-lg border border-border p-1 dark:border-border" role="group" aria-label="Theme">
                {THEMES.map((option: Theme) => (
                  <button
                    key={option}
                    type="button"
                    data-testid={`theme-${option}`}
                    aria-pressed={draft.theme === option}
                    onClick={() => {
                      patch({ theme: option });
                      void update({ theme: option });
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${
                      draft.theme === option ? 'bg-primary text-primary-contrast' : 'text-text-muted'
                    }`}
                  >
                    <Icon name={option === 'dark' ? 'moon' : 'sun'} className="h-4 w-4" />
                    {t(`settings.theme.${option}`)}
                  </button>
                ))}
              </div>
            </div>
            <label>
              <div className="mb-1.5 text-[11px] uppercase tracking-wide text-text-muted">Language</div>
              <select
                data-testid="language-select"
                className={FIELD}
                value={draft.language}
                onChange={(event) => patch({ language: event.target.value as Language })}
              >
                {LANGUAGES.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-4">
            <div className="mb-1.5 text-[11px] uppercase tracking-wide text-text-muted">Output folder</div>
            <p data-testid="output-dir" className="break-all rounded-lg bg-surface-raised px-3 py-2 font-mono text-xs dark:bg-surface">
              {draft.outputDir}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                data-testid="choose-output-dir"
                onClick={() =>
                  void api.settings.chooseOutputDir().then((result) => {
                    if (result.outputDir) patch({ outputDir: result.outputDir });
                  })
                }
              >
                <Icon name="folder" className="h-4 w-4" /> Choose folder
              </Button>
              <Button variant="ghost" onClick={() => void openOutputDir()}>
                Open folder
              </Button>
            </div>
          </div>
        </Card>

        <section tabIndex={-1} id="settings-section-video" className="scroll-mt-32">
        <Card>
          <CardTitle>Images</CardTitle>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>
              Engine URL
              <input data-testid="settings-images-engine" className={`${FIELD} mt-1`} value={draft.images.engineUrl} onChange={(e) => patchImages({ engineUrl: e.target.value })} />
            </label>
            <label className={LABEL}>
              Workflow file
              <div className="mt-1 flex gap-2">
                <input className={FIELD} value={draft.images.workflow} onChange={(e) => patchImages({ workflow: e.target.value })} />
                <Button variant="ghost" onClick={() => void pick('image-workflow', 'images')}>Browse</Button>
              </div>
            </label>
            <label className={LABEL}>
              Width
              <input type="number" min={64} max={8192} className={`${FIELD} mt-1`} value={draft.images.width} onChange={(e) => patchImages({ width: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Height
              <input type="number" min={64} max={8192} className={`${FIELD} mt-1`} value={draft.images.height} onChange={(e) => patchImages({ height: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Timeout (seconds)
              <input type="number" min={10} max={3600} className={`${FIELD} mt-1`} value={draft.images.timeoutSec} onChange={(e) => patchImages({ timeoutSec: Number(e.target.value) })} />
            </label>
          </div>
        </Card>
        </section>

        <Card>
          <CardTitle>Final video</CardTitle>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>
              Resolution
              <select data-testid="render-resolution-setting" className={`${FIELD} mt-1`} value={draft.render.resolution} onChange={(e) => patchRender({ resolution: e.target.value as AppSettings['render']['resolution'] })}>
                {['720p', '1080p', '1440p', '2160p'].map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label className={LABEL}>
              Frame rate
              <select data-testid="render-fps-setting" className={`${FIELD} mt-1`} value={draft.render.fps} onChange={(e) => patchRender({ fps: Number(e.target.value) })}>
                {[24, 25, 30, 60].map((fps) => <option key={fps} value={fps}>{fps} fps</option>)}
              </select>
            </label>
            <label className={LABEL}>
              Encoder
              <select data-testid="render-encoder-setting" className={`${FIELD} mt-1`} value={draft.render.encoder} onChange={(e) => patchRender({ encoder: e.target.value as AppSettings['render']['encoder'] })}>
                <option value="auto">Auto</option>
                <option value="gpu">GPU</option>
                <option value="cpu">CPU</option>
              </select>
            </label>
            <label className={LABEL}>
              Video shape
              <select
                data-testid="render-aspect-setting"
                className={`${FIELD} mt-1`}
                value={draft.render.aspect}
                onChange={(e) => patchRender({ aspect: e.target.value as AppSettings['render']['aspect'] })}
              >
                <option value="16:9">16:9</option>
                <option value="9:16">9:16</option>
                <option value="1:1">1:1</option>
              </select>
            </label>
            <label className={LABEL}>
              Crossfade (seconds)
              <input data-testid="render-crossfade-setting" type="number" min={0} max={2} step={0.1} className={`${FIELD} mt-1`} value={draft.render.crossfadeSec} onChange={(e) => patchRender({ crossfadeSec: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Motion strength ({draft.render.motionStrength})
              <input className={RANGE} type="range" min={0} max={100} value={draft.render.motionStrength} onChange={(e) => patchRender({ motionStrength: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Pause between scenes (s)
              <input type="number" min={0} max={5} step={0.1} className={`${FIELD} mt-1`} value={draft.render.pauseBetweenScenesSec} onChange={(e) => patchRender({ pauseBetweenScenesSec: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              End silence (s)
              <input type="number" min={0} max={10} step={0.1} className={`${FIELD} mt-1`} value={draft.render.endSilenceSec} onChange={(e) => patchRender({ endSilenceSec: Number(e.target.value) })} />
            </label>
            <label className="flex items-center gap-2 pt-5 text-sm">
              <input type="checkbox" checked={draft.render.chapterTitles} onChange={(e) => patchRender({ chapterTitles: e.target.checked })} />
              Chapter titles
            </label>
            <label className={LABEL}>
              Title font
              <div className="mt-1 flex gap-2">
                <input className={FIELD} value={draft.render.titleFontPath} onChange={(e) => patchRender({ titleFontPath: e.target.value })} />
                <Button variant="ghost" onClick={() => void pick('title-font', 'render')}>Browse</Button>
              </div>
            </label>
            <label className="flex items-center gap-2 pt-5 text-sm">
              <input data-testid="render-captions-setting" type="checkbox" checked={draft.render.burnCaptions} onChange={(e) => patchRender({ burnCaptions: e.target.checked })} />
              Burn captions
            </label>
            <label className={`${LABEL} sm:col-span-2`}>
              FFmpeg path (optional)
              <input data-testid="render-ffmpeg-setting" className={`${FIELD} mt-1 font-mono text-xs`} value={draft.render.ffmpegPath} onChange={(e) => patchRender({ ffmpegPath: e.target.value })} />
            </label>
            {probe && (
              <p
                data-testid="render-probe"
                data-available={probe.available ? 'yes' : 'no'}
                className={`sm:col-span-2 rounded-lg px-3 py-2 text-xs ${
                  probe.available
                    ? 'bg-success/10 text-success dark:bg-success/10 dark:text-success'
                    : 'bg-warning/10 text-warning dark:bg-warning/10 dark:text-warning'
                }`}
              >
                {probe.available
                  ? `FFmpeg ${probe.version ?? 'found'} · encoder ${probe.encoder ?? 'libx264'}`
                  : (probe.error ?? 'FFmpeg is not available yet.')}
              </p>
            )}
          </div>
        </Card>

        <Card>
          <CardTitle>Video scenes</CardTitle>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className={`${LABEL} sm:col-span-2`}>
              Workflow file
              <div className="mt-1 flex gap-2">
                <input className={FIELD} value={draft.videoScenes.workflow} onChange={(e) => patchVideo({ workflow: e.target.value })} />
                <Button variant="ghost" onClick={() => void pick('video-workflow', 'video')}>Browse</Button>
              </div>
            </label>
            <label className={LABEL}>
              Max chained clips
              <input type="number" min={1} max={20} className={`${FIELD} mt-1`} value={draft.videoScenes.maxChainedClips} onChange={(e) => patchVideo({ maxChainedClips: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Short clip behaviour
              <select className={`${FIELD} mt-1`} value={draft.videoScenes.shortClipBehavior} onChange={(e) => patchVideo({ shortClipBehavior: e.target.value as AppSettings['videoScenes']['shortClipBehavior'] })}>
                <option value="loop">Loop</option>
                <option value="freeze">Freeze last frame</option>
                <option value="trim">Trim narration</option>
              </select>
            </label>
            <label className={LABEL}>
              Width
              <input type="number" min={64} max={8192} className={`${FIELD} mt-1`} value={draft.videoScenes.width} onChange={(e) => patchVideo({ width: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Height
              <input type="number" min={64} max={8192} className={`${FIELD} mt-1`} value={draft.videoScenes.height} onChange={(e) => patchVideo({ height: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Frames (0 = workflow default)
              <input type="number" min={0} max={10000} className={`${FIELD} mt-1`} value={draft.videoScenes.frames} onChange={(e) => patchVideo({ frames: Number(e.target.value) })} />
            </label>
            <label className={LABEL}>
              Negative prompt
              <input className={`${FIELD} mt-1`} value={draft.videoScenes.negativePrompt} onChange={(e) => patchVideo({ negativePrompt: e.target.value })} />
            </label>
            <div className="sm:col-span-2">
              <Button variant="ghost" onClick={() => void api.models.checkModels().then((r) => setMessage(r.ok ? `All ${r.checked} component sets are present.` : `Missing: ${r.missing.map((m) => m.itemName).join(', ')}`))}>
                Check models
              </Button>
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Video shape</CardTitle>
          <div className="mt-3 flex flex-wrap gap-2">
            {(['16:9', '9:16', '1:1'] as const).map((shape) => (
              <button
                key={shape}
                type="button"
                data-testid={`render-aspect-setting-${shape}`}
                onClick={() => patchRender({ aspect: shape })}
                className={`rounded-lg border px-4 py-2 text-sm ${draft.render.aspect === shape ? 'border-primary bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary' : 'border-border'}`}
              >
                {shape}
              </button>
            ))}
          </div>
        </Card>

        <StockKeysPanel />

        <section tabIndex={-1} id="settings-section-audio" className="scroll-mt-32">
        <Card>
          <CardTitle>Audio</CardTitle>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>Music volume ({draft.audio.musicVolume})<input className={RANGE} type="range" min={0} max={100} value={draft.audio.musicVolume} onChange={(e) => patchAudio({ musicVolume: Number(e.target.value) })} /></label>
            <label className={LABEL}>Voice runs on<select className={`${FIELD} mt-1`} value={draft.audio.voiceDevice} onChange={(e) => patchAudio({ voiceDevice: e.target.value as 'cpu' | 'gpu' })}><option value="cpu">CPU</option><option value="gpu">GPU</option></select></label>
            <label className={LABEL}>Emotion ({draft.audio.emotion})<input className={RANGE} type="range" min={0} max={100} value={draft.audio.emotion} onChange={(e) => patchAudio({ emotion: Number(e.target.value) })} /></label>
            <label className={LABEL}>Pacing ({draft.audio.pacing})<input className={RANGE} type="range" min={0} max={100} value={draft.audio.pacing} onChange={(e) => patchAudio({ pacing: Number(e.target.value) })} /></label>
            <label className={LABEL}>Variation ({draft.audio.variation})<input className={RANGE} type="range" min={0} max={100} value={draft.audio.variation} onChange={(e) => patchAudio({ variation: Number(e.target.value) })} /></label>
            <label className={LABEL}>Pause between sentences (s)<input type="number" min={0} max={2} step={0.1} className={`${FIELD} mt-1`} value={draft.audio.pauseBetweenSentencesSec} onChange={(e) => patchAudio({ pauseBetweenSentencesSec: Number(e.target.value) })} /></label>
          </div>
        </Card>
        </section>

        <Card>
          <CardTitle>Defaults for new videos</CardTitle>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <label className={LABEL}>Voice<input className={`${FIELD} mt-1`} value={draft.videoDefaults.voice} onChange={(e) => patchDefaults({ voice: e.target.value })} /></label>
            <label className={LABEL}>Voice effect<input className={`${FIELD} mt-1`} value={draft.videoDefaults.voiceEffect} onChange={(e) => patchDefaults({ voiceEffect: e.target.value })} /></label>
            <label className="flex items-center gap-2 pt-5 text-sm"><input type="checkbox" checked={draft.videoDefaults.studioClean} onChange={(e) => patchDefaults({ studioClean: e.target.checked })} />Studio clean</label>
          </div>
        </Card>

        <Card>
          <CardTitle>Backup</CardTitle>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="ghost" onClick={() => void api.settings.exportSettings().then((r) => setMessage(r.ok ? `Exported to ${r.path}` : r.error ?? 'Export failed.'))}>Export settings</Button>
            <Button variant="ghost" onClick={() => void api.settings.importSettings().then((r) => { if (r.ok && r.settings) { setDraft(r.settings.settings); setMessage('Settings imported.'); } else if (!r.canceled) setMessage(r.error ?? 'Import failed.'); })}>Import settings</Button>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.backup.notifyWhenDone} onChange={(e) => patch({ backup: { ...draft.backup, notifyWhenDone: e.target.checked } })} />Notify when done</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid="settings-sound-when-done" checked={draft.backup.soundWhenDone} onChange={(e) => patch({ backup: { ...draft.backup, soundWhenDone: e.target.checked } })} />Play a sound when a build finishes</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.backup.crashReports} onChange={(e) => patch({ backup: { ...draft.backup, crashReports: e.target.checked } })} />Keep opt-in local crash reports</label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                data-testid="settings-usage-telemetry"
                checked={Boolean(draft.usageTelemetryOptIn)}
                onChange={(e) => patch({ usageTelemetryOptIn: e.target.checked })}
              />
              Opt-in anonymous usage counters (builds started/finished &amp; failure categories only — never content)
            </label>
          </div>
          <p className="mt-2 text-xs text-text-muted">Exports never include API keys.</p>
        </Card>

        <section tabIndex={-1} id="settings-section-accessibility" className="scroll-mt-32">
          <Card>
            <CardTitle>Accessibility</CardTitle>
            <label className="mt-3 flex items-start gap-3 text-body">
              <input className="mt-1 accent-primary" type="checkbox" checked={reduceMotion} onChange={(event) => {
                setReduceMotion(event.target.checked);
                setReducedMotion(event.target.checked);
              }} />
              <span>Reduce interface motion
                <span className="block text-caption text-text-muted">Applies immediately. The app also follows your Windows motion preference.</span>
              </span>
            </label>
          </Card>
        </section>
        <section tabIndex={-1} id="settings-section-accounts" className="scroll-mt-32"><ApiKeysPanel safeStorage={state?.capabilities.safeStorage ?? false} /></section>
        <section tabIndex={-1} id="settings-section-storage" className="scroll-mt-32"><StoragePanel /></section>
        <CostLedgerPanel />
        <section tabIndex={-1} id="settings-section-privacy" className="scroll-mt-32"><LegalPages /></section>
        <LicensesPanel />
      </div>
    </div>
  );
}
