// The Look tab: style presets, "My styles", the colour grade, film effects,
// caption styling and the watermark, with a live preview of the first picture.
// Everything here ends up in the final MP4 (16:9 and 9:16 alike).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CAPTION_STYLE_IDS,
  DEFAULT_CAPTIONS,
  DEFAULT_EFFECTS,
  DEFAULT_GRADE,
  DEFAULT_LOOK,
  LOOK_VIDEO_TYPES,
  MAX_REFERENCE_IMAGES,
  WATERMARK_POSITIONS,
  type CaptionStyleId,
  type GradeMode,
  type LookSettings,
  type LookVideoType,
  type MyStyle,
  type StylePresetId,
  type WatermarkPosition,
} from '../../../shared/look';
import type { LookSnapshot } from '../../../shared/types';
import { presetLook, stylePromptSuffix } from '../../../core/look';
import { getStylePreset, STYLE_PRESETS } from '../../../core/look/presets';
import { FONT_CANDIDATES } from '../../../core/look/font-families';
import { t } from '../../i18n';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import { Card, CardTitle, DetailsSection } from '../../components/Page';

const FIELD =
  'rounded-lg border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'text-[11px] uppercase tracking-wide text-text-muted';
const SECTION = 'mt-4 border-t border-border pt-4 dark:border-border';

const FONTS = FONT_CANDIDATES.map((entry) => entry.family);

function percent(value: number, max: number): string {
  return Math.round((Math.max(0, Math.min(max, value)) / max) * 100) + '%';
}

export interface LookPanelProps {
  projectId: string;
  look: LookSettings;
  onChange(next: LookSettings): void;
  /** A saved style applied on top of the look (prompt language + references). */
  myStyleId: string | null;
  onMyStyle(id: string | null): void;
}

export default function LookPanel({ projectId, look, onChange, myStyleId, onMyStyle }: LookPanelProps) {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<LookSnapshot | null>(null);
  const [frame, setFrame] = useState<{ imageDataUrl: string | null; width: number; height: number } | null>(null);
  const [gradeReason, setGradeReason] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [styleName, setStyleName] = useState('');
  const [styleDescription, setStyleDescription] = useState('');
  const [stylePrompt, setStylePrompt] = useState('');
  const [references, setReferences] = useState<string[]>([]);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const previewSeq = useRef(0);

  const patch = useCallback(
    (next: Partial<LookSettings>) => {
      onChange({ ...look, ...next });
    },
    [look, onChange],
  );

  const refresh = useCallback(async () => {
    try {
      const next = await api.look.snapshot(projectId);
      setSnapshot(next);
      setFrame(next.frame);
      setGradeReason(next.gradeReason);
      setWarnings(next.warnings);
    } catch {
      setMessage({ tone: 'error', text: t('look.snapshotFailed') });
    }
  }, [api, projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The preview is debounced and sequenced: a slow answer for an older look must
  // never overwrite the newest one.
  useEffect(() => {
    const seq = ++previewSeq.current;
    const timer = setTimeout(() => {
      void api.look
        .preview({ projectId, look, myStyleId })
        .then((result) => {
          if (seq !== previewSeq.current) return;
          if (result.ok) {
            setFrame(result.frame ?? null);
            setGradeReason(result.gradeReason ?? '');
            setWarnings(result.warnings ?? []);
          }
        })
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [api, projectId, look, myStyleId]);

  const presets =
    snapshot?.presets ??
    STYLE_PRESETS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      group: preset.group,
      labelKey: preset.labelKey,
      ledeKey: preset.ledeKey,
      promptSuffix: preset.promptSuffix,
      negativePrompt: preset.negativePrompt,
      colourGradeHint: preset.colourGradeHint,
      samples: preset.samplePrompts.length,
      previewImage: preset.previewImage ?? null,
    }));
  const styles = useMemo(() => snapshot?.styles ?? [], [snapshot]);

  const applyPreset = (id: StylePresetId) => {
    const preset = getStylePreset(id);
    if (!preset) return;
    const knobs = presetLook(preset);
    patch({
      preset: id,
      grade: { ...DEFAULT_GRADE, ...knobs.grade, mode: 'custom' },
      effects: { ...DEFAULT_EFFECTS, ...knobs.effects },
      captions: { ...DEFAULT_CAPTIONS, ...knobs.captions },
    });
  };

  const applyStyle = (style: MyStyle) => {
    onMyStyle(style.id);
    setStyleName(style.name);
    setStyleDescription(style.description);
    setStylePrompt(style.promptSuffix);
    setReferences(style.referenceImages);
    patch({
      preset: 'custom',
      grade: style.grade,
      effects: style.effects,
      captions: style.captions,
      watermark: style.watermark,
    });
  };

  const saveStyle = async () => {
    if (!styleName.trim()) {
      setMessage({ tone: 'error', text: t('look.saveFailed') });
      return;
    }
    setBusy(true);
    try {
      const result = await api.look.saveStyle({
        id: myStyleId ?? undefined,
        name: styleName.trim(),
        description: styleDescription,
        promptSuffix: stylePrompt,
        referenceImages: references,
        grade: look.grade,
        effects: look.effects,
        captions: look.captions,
        watermark: look.watermark,
      });
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error ?? t('look.saveFailed') });
        return;
      }
      setMessage({ tone: 'ok', text: t('look.saved') });
      if (result.style) onMyStyle(result.style.id);
      await refresh();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : t('look.saveFailed') });
    } finally {
      setBusy(false);
    }
  };

  const addReferences = async () => {
    setBusy(true);
    try {
      const result = await api.look.addReferences(myStyleId);
      if (!result.ok) {
        if (result.error && result.error !== 'No images chosen.') {
          setMessage({ tone: 'error', text: result.error });
        }
        return;
      }
      setReferences(result.paths ?? []);
      setMessage({ tone: 'ok', text: t('look.saved') });
    } finally {
      setBusy(false);
    }
  };

  const matchFrame = async () => {
    setBusy(true);
    try {
      const result = await api.look.matchFrame({ styleId: myStyleId });
      if (!result.ok || !result.swatch) {
        if (result.error && result.error !== 'No frame chosen.') {
          setMessage({ tone: 'error', text: result.error });
        }
        return;
      }
      patch({
        grade: {
          ...look.grade,
          mode: 'reference',
          referencePath: result.path ?? null,
          referenceSwatch: result.swatch,
        },
      });
      setMessage({
        tone: 'ok',
        text: t('look.matched', { r: result.swatch.r, g: result.swatch.g, b: result.swatch.b }),
      });
    } finally {
      setBusy(false);
    }
  };

  const chooseLogo = async () => {
    setBusy(true);
    try {
      const result = await api.look.chooseLogo();
      if (!result.ok || !result.path) return;
      patch({ watermark: { ...look.watermark, kind: 'logo', logoPath: result.path } });
    } finally {
      setBusy(false);
    }
  };

  const removeStyle = async (style: MyStyle) => {
    await api.look.removeStyle(style.id);
    if (myStyleId === style.id) onMyStyle(null);
    await refresh();
  };

  const activeStyle = useMemo(() => styles.find((style) => style.id === myStyleId) ?? null, [styles, myStyleId]);

  const setGrade = (next: Partial<LookSettings['grade']>) => patch({ grade: { ...look.grade, ...next } });
  const setEffects = (next: Partial<LookSettings['effects']>) => patch({ effects: { ...look.effects, ...next } });
  const setCaptions = (next: Partial<LookSettings['captions']>) => patch({ captions: { ...look.captions, ...next } });
  const setWatermark = (next: Partial<LookSettings['watermark']>) =>
    patch({ watermark: { ...look.watermark, ...next } });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('look.title')}</CardTitle>
          <p className="mt-1 max-w-3xl text-xs text-text-muted">{t('look.lede')}</p>
        </div>

      </div>

      {message && (
        <p
          role="status"
          data-testid="look-message"
          className={
            message.tone === 'ok'
              ? 'mt-3 rounded-lg bg-success/10 px-3 py-2 text-xs text-success dark:bg-success/10 dark:text-success'
              : 'mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger'
          }
        >
          {message.text}
        </p>
      )}

      {warnings.length > 0 && (
        <ul
          data-testid="look-warnings"
          className="mt-3 space-y-1 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning dark:bg-warning/10 dark:text-warning"
        >
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(290px,1fr)_minmax(0,1.15fr)]">
        <div>
          {/* ----- presets ----- */}
          <h3 className={LABEL}>{t('look.styleSection')}</h3>
          <p className="mt-1 text-[11px] text-text-muted">{t('look.styleHint')}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {presets.map((preset) => {
              const active = look.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={'look-preset-' + preset.id}
                  aria-pressed={active}
                  onClick={() => applyPreset(preset.id as StylePresetId)}
                  className={
                    'rounded-lg border px-3 py-2 text-left transition-colors ' +
                    (active
                      ? 'border-primary bg-primary/10 dark:border-primary/50 dark:bg-primary/10'
                      : 'border-border hover:bg-surface-raised dark:border-border dark:hover:bg-surface-raised')
                  }
                >
                  {preset.previewImage && (
                    <img
                      src={preset.previewImage}
                      alt={preset.name}
                      className="mb-2 aspect-video w-full rounded object-cover"
                    />
                  )}
                  <span className="block text-xs font-semibold text-text dark:text-text">
                    {preset.name}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-text-muted">
                    {preset.group} · {preset.colourGradeHint}
                  </span>
                  <span className="mt-1 block text-[10px] uppercase tracking-wide text-success dark:text-success">
                    {t('look.samples', { count: preset.samples })}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ----- my styles ----- */}
          <div className={SECTION}>
            <h3 className={LABEL}>{t('look.myStyles')}</h3>
            <p className="mt-1 text-[11px] text-text-muted">
              {t('look.myStylesHint', { max: MAX_REFERENCE_IMAGES })}
            </p>
            {styles.length === 0 ? (
              <p className="mt-2 text-[11px] text-text-muted">{t('look.noMyStyles')}</p>
            ) : (
              <ul className="mt-2 space-y-1" data-testid="look-styles">
                {styles.map((style) => (
                  <li key={style.id} className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid={'look-style-' + style.id}
                      aria-pressed={myStyleId === style.id}
                      onClick={() => applyStyle(style)}
                      className={
                        'flex-1 rounded-lg border px-2.5 py-1.5 text-left text-xs ' +
                        (myStyleId === style.id
                          ? 'border-primary bg-primary/10 dark:border-primary/50 dark:bg-primary/10'
                          : 'border-border hover:bg-surface-raised dark:border-border dark:hover:bg-surface-raised')
                      }
                    >
                      <span className="font-medium">{style.name}</span>
                      {style.description && (
                        <span className="ml-2 text-[11px] text-text-muted">{style.description}</span>
                      )}
                      {style.referenceImages.length > 0 && (
                        <span className="ml-2 text-[10px] uppercase tracking-wide text-text-muted">
                          {t('look.referencesCount', {
                            count: style.referenceImages.length,
                            max: MAX_REFERENCE_IMAGES,
                          })}
                        </span>
                      )}
                    </button>
                    <Button data-testid={'look-delete-' + style.id} onClick={() => void removeStyle(style)}>
                      {t('look.deleteStyle')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.styleName')}</span>
                <input
                  type="text"
                  data-testid="look-style-name"
                  className={FIELD}
                  placeholder={t('look.styleNamePlaceholder')}
                  value={styleName}
                  onChange={(event) => setStyleName(event.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.styleDescription')}</span>
                <input
                  type="text"
                  data-testid="look-style-description"
                  className={FIELD}
                  placeholder={t('look.styleDescriptionPlaceholder')}
                  value={styleDescription}
                  onChange={(event) => setStyleDescription(event.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className={LABEL}>{t('look.promptSuffix')}</span>
                <input
                  type="text"
                  data-testid="look-style-prompt"
                  className={FIELD}
                  placeholder={t('look.promptSuffixPlaceholder')}
                  value={stylePrompt}
                  onChange={(event) => setStylePrompt(event.target.value)}
                />
              </label>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button data-testid="look-add-references" disabled={busy} onClick={() => void addReferences()}>
                {t('look.addReferences')}
              </Button>
              {references.length > 0 && (
                <span data-testid="look-references" className="text-[11px] text-text-muted">
                  {t('look.referencesCount', { count: references.length, max: MAX_REFERENCE_IMAGES })}
                </span>
              )}
              <span className="flex-1" />
              <Button variant="primary" data-testid="look-save-style" disabled={busy} onClick={() => void saveStyle()}>
                {t('look.saveStyle')}
              </Button>
            </div>
            {activeStyle && stylePromptSuffix(activeStyle) && (
              <p className="mt-2 text-[11px] text-text-muted">
                {t('look.promptSuffix')}: {stylePromptSuffix(activeStyle)}
              </p>
            )}
          </div>

          <DetailsSection label={t('look.advancedColor')} className={SECTION} testId="look-color-settings">
            {gradeReason && (
              <p data-testid="look-grade-reason" className="text-xs text-text-muted">
                {t('look.gradeReason', { reason: gradeReason })}
              </p>
            )}
          {/* ----- grade ----- */}
          <div>
            <h3 className={LABEL}>{t('look.grade')}</h3>
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.gradeMode')}</span>
                <select
                  data-testid="look-grade-mode"
                  className={FIELD}
                  value={look.grade.mode}
                  onChange={(event) => setGrade({ mode: event.target.value as GradeMode })}
                >
                  <option value="off">{t('look.gradeOff')}</option>
                  <option value="auto">{t('look.gradeAuto')}</option>
                  <option value="custom">{t('look.gradeCustom')}</option>
                  <option value="reference">{t('look.gradeReference')}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.videoType')}</span>
                <select
                  data-testid="look-video-type"
                  className={FIELD}
                  value={look.grade.videoType}
                  onChange={(event) => setGrade({ videoType: event.target.value as LookVideoType })}
                >
                  {LOOK_VIDEO_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t('look.type.' + type)}
                    </option>
                  ))}
                </select>
              </label>
              <Button data-testid="look-match-frame" disabled={busy} onClick={() => void matchFrame()}>
                {t('look.matchFrame')}
              </Button>
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['brightness', -0.3, 0.3, 0.01],
                  ['contrast', 0.5, 1.6, 0.01],
                  ['saturation', 0, 2, 0.01],
                  ['temperature', -1, 1, 0.01],
                  ['tint', -1, 1, 0.01],
                ] as const
              ).map(([key, min, max, step]) => (
                <label key={key} className="flex flex-col gap-1">
                  <span className={LABEL}>
                    {t('look.' + key)} · {look.grade[key].toFixed(2)}
                  </span>
                  <input
                    type="range"
                    data-testid={'look-grade-' + key}
                    min={min}
                    max={max}
                    step={step}
                    value={look.grade[key]}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      if (!Number.isFinite(next)) return;
                      // A manual change means the user is no longer on "off".
                      setGrade({ [key]: next, mode: look.grade.mode === 'off' ? 'custom' : look.grade.mode });
                    }}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* ----- effects ----- */}
          <div className={SECTION}>
            <h3 className={LABEL}>{t('look.effects')}</h3>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.grain')} · {look.effects.grain}
                </span>
                <input
                  type="range"
                  data-testid="look-grain"
                  min={0}
                  max={40}
                  step={1}
                  value={look.effects.grain}
                  onChange={(event) => setEffects({ grain: Number(event.target.value) })}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.vignette')} · {percent(look.effects.vignette, 1)}
                </span>
                <input
                  type="range"
                  data-testid="look-vignette"
                  min={0}
                  max={1}
                  step={0.05}
                  value={look.effects.vignette}
                  onChange={(event) => setEffects({ vignette: Number(event.target.value) })}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.letterbox')} · {percent(look.effects.letterbox, 0.2)}
                </span>
                <input
                  type="range"
                  data-testid="look-letterbox"
                  min={0}
                  max={0.2}
                  step={0.01}
                  value={look.effects.letterbox}
                  onChange={(event) => setEffects({ letterbox: Number(event.target.value) })}
                />
              </label>
            </div>
          </div>

          </DetailsSection>

          {/* ----- captions ----- */}
          <div className={SECTION}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={LABEL}>{t('look.captions')}</h3>
              <label className="flex items-center gap-1.5 text-[11px] text-text-muted">
                <input
                  type="checkbox"
                  data-testid="look-captions-enabled"
                  checked={look.captions.enabled}
                  onChange={(event) => setCaptions({ enabled: event.target.checked })}
                />
                {t('look.captionsOn')}
              </label>
            </div>
            <p className="mt-1 text-[11px] text-text-muted">{t('look.captionsHint')}</p>

            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.captionStyle')}</span>
                <select
                  data-testid="look-caption-style"
                  className={FIELD}
                  value={look.captions.style}
                  onChange={(event) => setCaptions({ style: event.target.value as CaptionStyleId })}
                >
                  {CAPTION_STYLE_IDS.map((style) => (
                    <option key={style} value={style}>
                      {t('look.caption.' + style)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <DetailsSection label={t('look.captionDetails')} className="mt-2" testId="look-caption-settings">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.captionFont')}</span>
                <select
                  data-testid="look-caption-font"
                  className={FIELD}
                  value={look.captions.font}
                  onChange={(event) => setCaptions({ font: event.target.value })}
                >
                  {FONTS.map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.captionPosition')}</span>
                <select
                  data-testid="look-caption-position"
                  className={FIELD}
                  value={look.captions.position}
                  onChange={(event) =>
                    setCaptions({ position: event.target.value as LookSettings['captions']['position'] })
                  }
                >
                  <option value="top">{t('look.position.top')}</option>
                  <option value="middle">{t('look.position.middle')}</option>
                  <option value="bottom">{t('look.position.bottom')}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.captionSize')} · {look.captions.sizePct.toFixed(1)}%
                </span>
                <input
                  type="range"
                  data-testid="look-caption-size"
                  min={2}
                  max={12}
                  step={0.5}
                  value={look.captions.sizePct}
                  onChange={(event) => setCaptions({ sizePct: Number(event.target.value) })}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.captionMaxWords')} · {look.captions.maxWords}
                </span>
                <input
                  type="range"
                  data-testid="look-caption-words"
                  min={1}
                  max={8}
                  step={1}
                  value={look.captions.maxWords}
                  onChange={(event) => setCaptions({ maxWords: Number(event.target.value) })}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.captionOutlineWidth')} · {look.captions.outlineWidth.toFixed(1)}
                </span>
                <input
                  type="range"
                  data-testid="look-caption-outline"
                  min={0}
                  max={6}
                  step={0.5}
                  value={look.captions.outlineWidth}
                  onChange={(event) => setCaptions({ outlineWidth: Number(event.target.value) })}
                />
              </label>
              {(
                [
                  ['color', 'look.captionColor'],
                  ['highlightColor', 'look.captionHighlight'],
                  ['backgroundColor', 'look.captionBackground'],
                  ['outlineColor', 'look.captionOutline'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex flex-col gap-1">
                  <span className={LABEL}>{t(label)}</span>
                  <input
                    type="color"
                    data-testid={'look-caption-' + key}
                    className="h-7 w-full rounded border border-border"
                    value={look.captions[key]}
                    onChange={(event) => setCaptions({ [key]: event.target.value })}
                  />
                </label>
              ))}
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.captionBackgroundOpacity')} · {percent(look.captions.backgroundOpacity, 1)}
                </span>
                <input
                  type="range"
                  data-testid="look-caption-bg-opacity"
                  min={0}
                  max={1}
                  step={0.05}
                  value={look.captions.backgroundOpacity}
                  onChange={(event) => setCaptions({ backgroundOpacity: Number(event.target.value) })}
                />
              </label>
              <label className="flex items-center gap-1.5 pt-4 text-[11px] text-text-muted">
                <input
                  type="checkbox"
                  data-testid="look-caption-uppercase"
                  checked={look.captions.uppercase}
                  onChange={(event) => setCaptions({ uppercase: event.target.checked })}
                />
                {t('look.captionUppercase')}
              </label>
              </div>
            </DetailsSection>
          </div>

          {/* ----- watermark ----- */}
          <div className={SECTION}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={LABEL}>{t('look.watermark')}</h3>
              <label className="flex items-center gap-1.5 text-[11px] text-text-muted">
                <input
                  type="checkbox"
                  data-testid="look-watermark-enabled"
                  checked={look.watermark.enabled}
                  onChange={(event) => setWatermark({ enabled: event.target.checked })}
                />
                {t('look.watermarkOn')}
              </label>
            </div>
            <DetailsSection label={t('look.watermarkOptions')} className="mt-2" testId="look-watermark-settings">
              <p className="text-[11px] text-text-muted">{t('look.watermarkHint')}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.watermarkKind')}</span>
                <select
                  data-testid="look-watermark-kind"
                  className={FIELD}
                  value={look.watermark.kind}
                  onChange={(event) => setWatermark({ kind: event.target.value as 'text' | 'logo' })}
                >
                  <option value="text">{t('look.watermarkText')}</option>
                  <option value="logo">{t('look.watermarkLogo')}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>{t('look.watermarkPosition')}</span>
                <select
                  data-testid="look-watermark-position"
                  className={FIELD}
                  value={look.watermark.position}
                  onChange={(event) => setWatermark({ position: event.target.value as WatermarkPosition })}
                >
                  {WATERMARK_POSITIONS.map((position) => (
                    <option key={position} value={position}>
                      {position}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.watermarkSize')} · {look.watermark.sizePct.toFixed(1)}%
                </span>
                <input
                  type="range"
                  data-testid="look-watermark-size"
                  min={2}
                  max={25}
                  step={0.5}
                  value={look.watermark.sizePct}
                  onChange={(event) => setWatermark({ sizePct: Number(event.target.value) })}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.watermarkOpacity')} · {percent(look.watermark.opacity, 1)}
                </span>
                <input
                  type="range"
                  data-testid="look-watermark-opacity"
                  min={0}
                  max={1}
                  step={0.05}
                  value={look.watermark.opacity}
                  onChange={(event) => setWatermark({ opacity: Number(event.target.value) })}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>
                  {t('look.watermarkMargin')} · {look.watermark.marginPct.toFixed(1)}%
                </span>
                <input
                  type="range"
                  data-testid="look-watermark-margin"
                  min={0}
                  max={20}
                  step={0.5}
                  value={look.watermark.marginPct}
                  onChange={(event) => setWatermark({ marginPct: Number(event.target.value) })}
                />
              </label>
            </div>

            {look.watermark.kind === 'text' ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>{t('look.watermarkTextLabel')}</span>
                  <input
                    type="text"
                    data-testid="look-watermark-text"
                    className={FIELD}
                    placeholder={t('look.watermarkTextPlaceholder')}
                    value={look.watermark.text}
                    onChange={(event) => setWatermark({ text: event.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>{t('look.watermarkFont')}</span>
                  <select
                    data-testid="look-watermark-font"
                    className={FIELD}
                    value={look.watermark.font}
                    onChange={(event) => setWatermark({ font: event.target.value })}
                  >
                    {FONTS.map((font) => (
                      <option key={font} value={font}>
                        {font}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className={LABEL}>{t('look.watermarkColor')}</span>
                  <input
                    type="color"
                    data-testid="look-watermark-color"
                    className="h-7 w-full rounded border border-border"
                    value={look.watermark.color}
                    onChange={(event) => setWatermark({ color: event.target.value })}
                  />
                </label>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button data-testid="look-choose-logo" disabled={busy} onClick={() => void chooseLogo()}>
                  {t('look.chooseLogo')}
                </Button>
                <span data-testid="look-logo" className="text-[11px] text-text-muted">
                  {look.watermark.logoPath
                    ? t('look.logoChosen', { name: look.watermark.logoPath.split(/[\\/]/).pop() ?? '' })
                    : t('look.noLogo')}
                </span>
              </div>
            )}
            </DetailsSection>
          </div>
        </div>

        {/* ----- preview ----- */}
        <div className="studio-pin min-w-0 rounded-lg border border-border bg-background p-4">
          <h3 className={LABEL}>{t('look.preview')}</h3>
          <p className="mt-1 text-[11px] text-text-muted">{t('look.previewHint')}</p>
          <div
            data-testid="look-preview"
            className="mt-2 overflow-hidden rounded-lg border border-border bg-black dark:border-border"
            style={{ aspectRatio: '16 / 9' }}
          >
            {frame?.imageDataUrl ? (
              <img
                src={frame.imageDataUrl}
                alt={t('look.previewFrame')}
                className="h-full w-full object-cover"
                style={{
                  filter: [
                    'brightness(' + (1 + look.grade.brightness * 2).toFixed(2) + ')',
                    'contrast(' + look.grade.contrast.toFixed(2) + ')',
                    'saturate(' + look.grade.saturation.toFixed(2) + ')',
                    look.grade.temperature > 0
                      ? 'sepia(' + (look.grade.temperature * 0.35).toFixed(2) + ')'
                      : 'hue-rotate(' + (look.grade.temperature * 12).toFixed(0) + 'deg)',
                  ].join(' '),
                }}
              />
            ) : (
              <div className="grid h-full place-items-center px-3 text-center text-[11px] text-text-muted">
                {t('look.previewEmpty')}
              </div>
            )}
          </div>
          <p className="mt-2 text-[11px] text-text-muted">
            {t('look.captionStyle')}: {t('look.caption.' + look.captions.style)}
            {look.watermark.enabled ? ' · ' + t('look.watermark') + ': ' + look.watermark.position : ''}
          </p>
          <Button className="mt-2" data-testid="look-reset" onClick={() => onChange(DEFAULT_LOOK)}>
            {t('look.reset')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
