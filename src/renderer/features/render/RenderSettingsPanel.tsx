// Settings → Rendering: shape, frame rate, crossfade, captions and the optional
// FFmpeg path. Everything here feeds the render job's defaults.
import { useEffect, useState } from 'react';
import type { RenderSettings } from '../../../shared/types';
import type { RenderProbe } from '../../../shared/timeline';
import { t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import { Card, CardTitle } from '../../components/Page';
import Button from '../../components/Button';

const FIELD =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

export default function RenderSettingsPanel({
  settings,
  onUpdate,
}: {
  settings: RenderSettings;
  onUpdate(patch: Partial<RenderSettings>): void;
}) {
  const [probe, setProbe] = useState<RenderProbe | null>(null);

  useEffect(() => {
    void getApi()
      .render.probe()
      .then(setProbe)
      .catch(() => setProbe(null));
  }, []);

  return (
    <Card>
      <CardTitle>{t('settings.rendering')}</CardTitle>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('settings.renderingHint')}</p>

      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {t('render.aspect')}
          <select
            data-testid="render-aspect-setting"
            className={FIELD + ' mt-1'}
            value={settings.aspect}
            onChange={(e) => onUpdate({ aspect: e.target.value === '9:16' ? '9:16' : '16:9' })}
          >
            <option value="16:9">{t('render.wide')}</option>
            <option value="9:16">{t('render.vertical')}</option>
          </select>
        </label>

        <label className="flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {t('settings.fps')}
          <select
            data-testid="render-fps-setting"
            className={FIELD + ' mt-1'}
            value={settings.fps}
            onChange={(e) => onUpdate({ fps: Number(e.target.value) })}
          >
            {[24, 25, 30, 60].map((fps) => (
              <option key={fps} value={fps}>
                {fps} fps
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          {t('render.crossfade')}
          <input
            type="number"
            min={0}
            max={2}
            step={0.1}
            data-testid="render-crossfade-setting"
            className={FIELD + ' mt-1'}
            value={settings.crossfadeSec}
            onChange={(e) => onUpdate({ crossfadeSec: Number(e.target.value) })}
          />
        </label>

        <label className="flex items-center gap-2 pt-5 text-sm text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            data-testid="render-captions-setting"
            checked={settings.burnCaptions}
            onChange={(e) => onUpdate({ burnCaptions: e.target.checked })}
          />
          {t('render.burnCaptions')}
        </label>

        <label className="flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500 sm:col-span-2">
          {t('settings.ffmpegPath')}
          <input
            type="text"
            data-testid="render-ffmpeg-setting"
            className={FIELD + ' mt-1 font-mono text-xs'}
            placeholder={t('settings.ffmpegPlaceholder')}
            value={settings.ffmpegPath}
            onChange={(e) => onUpdate({ ffmpegPath: e.target.value })}
          />
        </label>
      </div>

      {probe && (
        <p
          data-testid="render-probe"
          data-available={probe.available ? 'yes' : 'no'}
          className={
            probe.available
              ? 'mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'mt-3 whitespace-pre-line rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
          }
        >
          {probe.available
            ? t('settings.ffmpegFound', {
                encoder: probe.encoder ?? 'libx264',
                version: probe.version ?? 'unknown',
              })
            : (probe.error ?? t('render.needFfmpeg'))}
        </p>
      )}

      <div className="mt-3">
        <Button
          onClick={() => {
            void getApi()
              .render.probe()
              .then(setProbe)
              .catch(() => setProbe(null));
          }}
        >
          {t('settings.recheck')}
        </Button>
      </div>
    </Card>
  );
}
