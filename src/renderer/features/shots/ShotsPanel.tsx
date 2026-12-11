// Shots: the Auto Director and the Shot Builder. The panel is honest about what
// it cannot do — with no language model key the built-in rules run instead, and a
// hand-set shot is shown as a lock the director will never overwrite.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SHOT_ANGLES,
  SHOT_LENSES,
  SHOT_LIGHTS,
  SHOT_MOTIONS,
  SHOT_SIZES,
  type SceneShot,
  type ShotPresetId,
  type ShotSource,
  type ShotValues,
  type ShotsSnapshot,
} from '../../../shared/shots';
import { SHOT_PRESETS, describeShot } from '../../../core/shots/presets';
import type { CameraPreset } from '../../../shared/libraries';
import type { Scene } from '../../../core/script';
import { formatUsd } from '../../../core/providers/pricing';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';

const FIELD =
  'rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text';

const SOURCE_LABEL: Record<ShotSource, string> = {
  manual: 'shots.manual',
  preset: 'shots.preset',
  auto: 'shots.auto',
  model: 'shots.model',
};

const SIZE_OPTIONS = SHOT_SIZES;
const ANGLE_OPTIONS = SHOT_ANGLES;
const LENS_OPTIONS = SHOT_LENSES;
const LIGHT_OPTIONS = SHOT_LIGHTS;
const MOTION_OPTIONS = SHOT_MOTIONS;

export interface ShotsPanelProps {
  projectId: string;
  scenes: Scene[];
  /** True while a build holds the project: shots then apply to the next build. */
  locked: boolean;
}

function sceneInputs(scenes: Scene[]) {
  return scenes.map((scene) => ({
    idx: scene.idx,
    chapter: scene.chapter,
    narration: scene.narration,
    dialogue: scene.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
    imgPrompt: scene.imgPrompt,
    durationSec: scene.estDurationSec,
  }));
}

function cameraPresetToShotValues(preset: CameraPreset): ShotValues {
  const size: ShotValues['size'] =
    preset.shotSize === 'medium-wide'
      ? 'wide'
      : preset.shotSize === 'medium-close-up'
        ? 'close-up'
        : preset.shotSize;
  const lower = preset.lensAngle.toLowerCase();
  const angle: ShotValues['angle'] = lower.includes('low')
    ? 'low'
    : lower.includes('high')
      ? 'high'
      : lower.includes('dutch')
        ? 'dutch'
        : lower.includes('overhead')
          ? 'overhead'
          : 'eye-level';
  const lens: ShotValues['lens'] =
    SHOT_LENSES.find((l) => lower.includes(l)) ?? '35mm';
  const motion: ShotValues['motion'] =
    preset.movementPath === 'push-in' ||
    preset.movementPath === 'pull-out' ||
    preset.movementPath === 'pan-left' ||
    preset.movementPath === 'pan-right' ||
    preset.movementPath === 'crane-up' ||
    preset.movementPath === 'handheld' ||
    preset.movementPath === 'static'
      ? preset.movementPath
      : 'push-in';
  return { size, angle, lens, light: 'natural', motion };
}

function DraftRow({
  shot,
  sceneIdx,
  busy,
  cameraPresets,
  onSave,
  onPreset,
  onClear,
}: {
  shot: SceneShot | null;
  sceneIdx: number;
  busy: boolean;
  cameraPresets: readonly CameraPreset[];
  onSave(values: ShotValues): void;
  onPreset(presetId: ShotPresetId): void;
  onClear(): void;
}) {
  const [draft, setDraft] = useState<ShotValues>({
    size: shot?.size ?? 'medium',
    angle: shot?.angle ?? 'eye-level',
    lens: shot?.lens ?? '35mm',
    light: shot?.light ?? 'natural',
    motion: shot?.motion ?? 'static',
  });

  useEffect(() => {
    if (!shot) return;
    setDraft({ size: shot.size, angle: shot.angle, lens: shot.lens, light: shot.light, motion: shot.motion });
  }, [shot?.sceneIdx, shot?.size, shot?.angle, shot?.lens, shot?.light, shot?.motion, shot]);

  const select = <K extends keyof ShotValues>(key: K, options: readonly ShotValues[K][]) => (
    <select
      className={FIELD}
      value={draft[key]}
      aria-label={t(`shots.${key}`)}
      onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value as ShotValues[K] }))}
    >
      {options.map((value) => (
        <option key={value} value={value}>
          {t(`shots.${key}.${value}`)}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mt-2 grid gap-2 border-t border-border pt-2 dark:border-border">
      <div className="flex flex-wrap items-center gap-1.5">
        {select('size', SIZE_OPTIONS)}
        {select('angle', ANGLE_OPTIONS)}
        {select('lens', LENS_OPTIONS)}
        {select('light', LIGHT_OPTIONS)}
        {select('motion', MOTION_OPTIONS)}
        <Button data-testid={`shot-save-${sceneIdx}`} disabled={busy} onClick={() => onSave(draft)}>
          {t('shots.save')}
        </Button>
        <Button data-testid={`shot-clear-${sceneIdx}`} disabled={busy || !shot} onClick={onClear}>
          {t('shots.clear')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] uppercase tracking-wide text-text-muted">
          {t('shots.presets')}
        </span>
        {SHOT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`shot-preset-${sceneIdx}-${preset.id}`}
            title={t(preset.ledeKey)}
            disabled={busy}
            onClick={() => onPreset(preset.id)}
            className="rounded-full border border-border px-2 py-0.5 text-[11px] text-text-muted hover:bg-surface-raised disabled:opacity-40 dark:border-border dark:text-text-muted dark:hover:bg-surface-raised"
          >
            {t(preset.labelKey)}
          </button>
        ))}
      </div>
      {cameraPresets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wide text-text-muted">
            Camera Library:
          </span>
          {cameraPresets.slice(0, 8).map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`camera-preset-${sceneIdx}-${preset.id}`}
              title={`${preset.style}: ${preset.description}`}
              disabled={busy}
              onClick={() => onSave(cameraPresetToShotValues(preset))}
              className="rounded-full border border-primary/30 bg-primary/5 px-2 py-0.5 text-[11px] text-primary hover:bg-primary/15 disabled:opacity-40"
            >
              {preset.name} ({preset.style})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ShotsPanel({ projectId, scenes, locked }: ShotsPanelProps) {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<ShotsSnapshot | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [openScene, setOpenScene] = useState<number | null>(null);
  const [cameraPresets, setCameraPresets] = useState<CameraPreset[]>([]);

  const load = useCallback(async () => {
    try {
      const [snap, presets] = await Promise.all([
        api.shots.snapshot(projectId),
        api.camera.list(),
      ]);
      setSnapshot(snap);
      setCameraPresets(presets);
    } catch {
      setSnapshot(null);
    }
  }, [api, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const byScene = useMemo(() => {
    const map = new Map<number, SceneShot>();
    for (const shot of snapshot?.shots ?? []) map.set(shot.sceneIdx, shot);
    return map;
  }, [snapshot]);

  const apply = async (label: string, fn: () => Promise<{ ok: boolean; shots?: SceneShot[]; error?: string }>) => {
    setBusy(label);
    setMessage(null);
    try {
      const result = await fn();
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('shots.failed') });
      } else if (result.shots) {
        setSnapshot((prev) => (prev ? { ...prev, shots: result.shots as SceneShot[] } : prev));
        setMessage({ tone: 'ok', text: t('shots.saved') });
      }
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('shots.failed') });
    } finally {
      setBusy(null);
    }
  };

  const direct = async () => {
    setBusy('direct');
    setMessage(null);
    try {
      const result = await api.shots.direct({ projectId, scenes: sceneInputs(scenes) });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message || t('shots.directFailed') });
        return;
      }
      setMessage({
        tone: 'ok',
        text:
          t('shots.directed', { count: result.value.shots.length, skipped: result.value.skipped.length }) +
          (result.value.call.cost.actual > 0
            ? ' · ' + t('ai.actualCost', { amount: formatUsd(result.value.call.cost.actual) })
            : ''),
      });
      await load();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('shots.directFailed') });
    } finally {
      setBusy(null);
    }
  };

  if (scenes.length === 0) {
    return (
      <Card>
        <CardTitle>{t('shots.title')}</CardTitle>
        <p className="mt-2 text-sm text-text-muted">{t('board.empty')}</p>
      </Card>
    );
  }

  const directed = snapshot?.shots.length ?? 0;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('shots.title')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-text-muted">{t('shots.lede')}</p>
        </div>
        <Button variant="primary" data-testid="shots-direct" disabled={busy !== null} onClick={() => void direct()}>
          {busy === 'direct' ? t('shots.directing') : t('shots.direct')}
        </Button>
      </div>

      <p className="mt-2 text-[11px] text-text-muted" data-testid="shots-summary">
        {t('shots.directHint')} {snapshot && !snapshot.aiReady ? t('shots.aiOff') : ''}
        {directed > 0 ? ` · ${directed}/${scenes.length}` : ''}
      </p>

      {locked && (
        <p
          data-testid="shots-locked"
          className="mt-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning dark:bg-warning/10 dark:text-warning"
        >
          {t('shots.locked')}
        </p>
      )}

      {message && (
        <p
          role="status"
          data-testid="shots-message"
          className={
            message.tone === 'ok'
              ? 'mt-2 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
              : 'mt-2 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
          }
        >
          {message.text}
        </p>
      )}

      <ol className="mt-3 divide-y divide-border text-xs dark:divide-border">
        {scenes.map((scene) => {
          const shot = byScene.get(scene.idx) ?? null;
          const open = openScene === scene.idx;
          return (
            <li key={scene.idx} data-testid={`shot-row-${scene.idx}`} className="py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-text-muted">
                  {t('board.scene', { n: scene.idx + 1 })}
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-text-muted"
                  data-testid={`shot-desc-${scene.idx}`}
                >
                  {shot ? describeShot(shot) : t('shots.none')}
                </span>
                {shot && (
                  <span
                    data-testid={`shot-source-${scene.idx}`}
                    className={
                      shot.source === 'manual' || shot.source === 'preset'
                        ? 'rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary dark:bg-primary/15 dark:text-primary'
                        : 'rounded-full bg-surface-raised px-2 py-0.5 text-[11px] text-text-muted dark:bg-surface-raised dark:text-text-muted'
                    }
                  >
                    {t(SOURCE_LABEL[shot.source])}
                  </span>
                )}
                <button
                  type="button"
                  data-testid={`shot-edit-${scene.idx}`}
                  onClick={() => setOpenScene(open ? null : scene.idx)}
                  className="rounded border border-border px-1.5 py-0.5 text-[11px] dark:border-border"
                >
                  {t('shots.edit')}
                </button>
              </div>

              {shot?.reason && (
                <p className="mt-1 pl-16 text-[11px] text-text-muted">
                  {t('shots.reason')}: {shot.reason}
                </p>
              )}

              {open && (
                <DraftRow
                  shot={shot}
                  sceneIdx={scene.idx}
                  busy={busy !== null}
                  cameraPresets={cameraPresets}
                  onSave={(values) =>
                    void apply('save', () => api.shots.set({ projectId, sceneIdx: scene.idx, values, force: true }))
                  }
                  onPreset={(presetId) =>
                    void apply('preset', () =>
                      api.shots.applyPreset({ projectId, sceneIdx: scene.idx, presetId, force: true }),
                    )
                  }
                  onClear={() =>
                    void apply('clear', async () => {
                      const result = await api.shots.clear({ projectId, sceneIdx: scene.idx });
                      return { ok: result.ok, shots: result.shots };
                    })
                  }
                />
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-3 flex justify-end">
        <Button
          data-testid="shots-clear-all"
          disabled={busy !== null || directed === 0}
          onClick={() =>
            void apply('clear-all', async () => {
              const result = await api.shots.clear({ projectId });
              return { ok: result.ok, shots: result.shots };
            })
          }
        >
          {t('shots.clearAll')}
        </Button>
      </div>
    </Card>
  );
}
