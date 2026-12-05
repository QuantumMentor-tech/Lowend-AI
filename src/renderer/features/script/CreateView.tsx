import { useDeferredValue, useMemo, useState } from 'react';
import {
  MODES,
  PRESETS,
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
import type { ScriptWorkspace } from './useScriptWorkspace';
import LongFormPanel from './LongFormPanel';

type CopyStatus = 'idle' | 'copied' | 'failed';

const FIELD =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500';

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
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-200'
                  : 'border-slate-200 text-slate-600 hover:border-indigo-300 dark:border-slate-800 dark:text-slate-300'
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
        <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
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
          <p className="mt-3 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
            {t('create.seasonHint')}
          </p>
        )}
      </Card>

      <AiScriptWriter
        projectId={workspace.projectId}
        presetId={form.preset}
        mode={form.mode}
        onGenerated={(script) => patchForm({ script })}
      />

      <Card>
        <Field label={t('create.scriptLabel')}>
          <textarea
            rows={16}
            spellCheck={false}
            className={`${FIELD} font-mono text-[13px] leading-relaxed`}
            value={form.script}
            placeholder={t('create.scriptPlaceholder')}
            onChange={(e) => patchForm({ script: e.target.value })}
          />
        </Field>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" data-testid="stats">
          {t('create.stats', {
            words: parsed.wordCount,
            duration: formatDuration(parsed.totalDurationSec),
            scenes: parsed.scenes.length,
          })}
        </p>
      </Card>

      {(form.mode === 'short_film' || form.mode === 'micro_drama') && (
        <LongFormPanel workspace={workspace} />
      )}

      <DoctorPanel diagnostics={diagnostics} onFix={fix} />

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
          <p role="status" className="mt-2 text-xs text-emerald-600 dark:text-emerald-300">
            {t('create.copied')}
          </p>
        )}
        {copyStatus === 'failed' && (
          <div role="alert" className="mt-2">
            <p className="text-xs text-rose-600 dark:text-rose-300">{t('create.copyFailed')}</p>
            <label className="mt-2 flex flex-col text-[11px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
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
