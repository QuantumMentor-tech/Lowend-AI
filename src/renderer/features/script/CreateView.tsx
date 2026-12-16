import { useDeferredValue, useMemo, useState } from 'react';
import {
  MODES,
  PRESETS,
  SAMPLE_SCRIPT,
  applyFix,
  buildAiPrompt,
  getPreset,
  runDoctor,
  type Fix,
  type Mode,
  type PresetId,
  type PromptVariant,
} from '../../../core/script';
import { formatDuration, t } from '../../i18n';
import Button from '../../components/Button';
import { Card } from '../../components/Page';
import DoctorPanel from './DoctorPanel';
import AiScriptWriter from '../ai/AiScriptWriter';
import AiReview from '../ai/AiReview';
import PromptTagLinter from '../../components/PromptTagLinter';
import type { ScriptWorkspace } from './useScriptWorkspace';
import LongFormPanel from './LongFormPanel';

type CopyStatus = 'idle' | 'copied' | 'failed';

const FIELD =
  'mt-1 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-text-muted';

function Field({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`${LABEL} ${className}`}>
      {label}
      {children}
    </label>
  );
}

export default function CreateView({ workspace }: { workspace: ScriptWorkspace }) {
  const { form, patchForm, buildStoryboard } = workspace;
  const deferredScript = useDeferredValue(form.script);
  const { parsed, diagnostics } = useMemo(() => runDoctor(deferredScript), [deferredScript]);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const [promptText, setPromptText] = useState('');
  const preset = getPreset(form.preset);

  const copyPrompt = async (variant: PromptVariant) => {
    const text = buildAiPrompt({ variant, mode: form.mode, presetId: form.preset, topic: form.topic });
    setPromptText(text);
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  };

  const fix = (f: Fix) => patchForm({ script: applyFix(form.script, f) });

  return (
    <div className="grid gap-4">
      <Card>
        <div className="mb-4 grid gap-2 sm:grid-cols-5" data-testid="mode-cards">
          {MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              data-testid={`mode-card-${mode}`}
              aria-pressed={form.mode === mode}
              onClick={() => patchForm({ mode })}
              className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                form.mode === mode
                  ? 'border-primary bg-primary/10 text-primary dark:bg-primary/10 dark:text-primary'
                  : 'border-border text-text-muted hover:border-primary/35 dark:border-border dark:text-text-muted'
              }`}
            >
              {t(`mode.${mode}`)}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('mode.label')}>
            <select className={FIELD} value={form.mode} onChange={(e) => patchForm({ mode: e.target.value as Mode })}>
              {MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {t(`mode.${mode}`)}
                </option>
              ))}
            </select>
          </Field>

          <Field label={t('preset.label')}>
            <select
              className={FIELD}
              value={form.preset}
              onChange={(e) => patchForm({ preset: e.target.value as PresetId })}
            >
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(`preset.${p.id}`)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <p className="mt-2 text-[11px] text-text-muted">
          {t('preset.aspect', { aspect: preset.aspect })} · {t('preset.target', { minutes: preset.targetMinutes })}
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label={t('create.titleLabel')}>
            <input
              type="text"
              className={FIELD}
              value={form.title}
              placeholder={parsed.title || t('create.titlePlaceholder')}
              onChange={(e) => patchForm({ title: e.target.value })}
            />
          </Field>
          <Field label={t('create.thumbnailLabel')}>
            <input
              type="text"
              className={FIELD}
              value={form.thumbnail}
              placeholder={parsed.thumbnail || t('create.thumbnailPlaceholder')}
              onChange={(e) => patchForm({ thumbnail: e.target.value })}
            />
          </Field>
        </div>

        {form.mode === 'season' && (
          <p className="mt-3 rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary dark:bg-primary/10 dark:text-primary">
            {t('create.seasonHint')}
          </p>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(245px,1fr)]">
        <Card className="min-w-0">
        <div className="mb-2 flex justify-end">
          <Button data-testid="load-sample" variant="ghost" onClick={() => patchForm({ script: SAMPLE_SCRIPT })}>
            {t('create.loadSample')}
          </Button>
        </div>
        <Field label={t('create.scriptLabel')}>
          <textarea
            rows={16}
            spellCheck={false}
            className={`${FIELD} font-mono text-[13px] leading-relaxed`}
            value={form.script}
            placeholder={t('create.scriptPlaceholder')}
            onChange={(e) => patchForm({ script: e.target.value })}
          />
          <PromptTagLinter
            prompt={form.script}
            projectId={workspace.projectId}
            onRewrite={(next) => patchForm({ script: next })}
          />
        </Field>
        <p className="mt-2 text-xs text-text-muted" data-testid="stats">
          {t('create.stats', {
            words: parsed.wordCount,
            duration: formatDuration(parsed.totalDurationSec),
            scenes: parsed.scenes.length,
          })}
        </p>
        </Card>
        <div className="min-w-0 space-y-4">
          <DoctorPanel diagnostics={diagnostics} onFix={fix} />
        </div>
      </div>

      <AiScriptWriter
        key={workspace.projectId}
        projectId={workspace.projectId}
        draftBrief={form.writerBrief}
        presetId={form.preset}
        mode={form.mode}
        onGenerated={(script, writerBrief) => patchForm({ script, writerBrief })}
      />

      {(form.mode === 'short_film' || form.mode === 'micro_drama') && (
        <LongFormPanel workspace={workspace} />
      )}

      <AiReview
        projectId={workspace.projectId}
        script={form.script}
        onApplyScript={(script) => patchForm({ script })}
      />

      <Card>
        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label={t('create.topicLabel')}>
            <input
              type="text"
              className={FIELD}
              value={form.topic}
              placeholder={t('create.topicPlaceholder')}
              onChange={(e) => patchForm({ topic: e.target.value })}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button data-testid="copy-prompt-single" onClick={() => void copyPrompt('single')}>
              {t('create.copyPromptSingle')}
            </Button>
            <Button data-testid="copy-prompt-season" onClick={() => void copyPrompt('season')}>
              {t('create.copyPromptSeason')}
            </Button>
          </div>
        </div>

        {copyStatus === 'copied' && (
          <p role="status" className="mt-2 text-xs text-success dark:text-success">
            {t('create.copied')}
          </p>
        )}
        {copyStatus === 'failed' && (
          <div role="alert" className="mt-2">
            <p className="text-xs text-danger dark:text-danger">{t('create.copyFailed')}</p>
            <label className="mt-2 flex flex-col text-[11px] uppercase tracking-wide text-text-muted">
              {t('create.promptPreview')}
              <textarea
                readOnly
                rows={8}
                value={promptText}
                onFocus={(e) => e.currentTarget.select()}
                className={`${FIELD} font-mono text-xs`}
              />
            </label>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Button
            variant="primary"
            data-testid="build-storyboard"
            onClick={buildStoryboard}
            disabled={parsed.scenes.length === 0}
          >
            {t('create.buildStoryboard')}
          </Button>
        </div>
      </Card>
    </div>
  );
}
