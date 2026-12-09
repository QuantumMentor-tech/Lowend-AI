import { useState } from 'react';
import type { ScriptWriterInput, WriteScriptResult } from '../../../shared/providers';
import type { Mode, PresetId } from '../../../core/script';
import { formatUsd } from '../../../core/providers/pricing';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';
import { useAiEstimate } from '../../hooks/useAiEstimate';
import CostBadge from './CostBadge';

const FIELD =
  'mt-1 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-surface dark:text-text';
const LABEL = 'flex flex-col text-[11px] uppercase tracking-wide text-text-muted';

const TONES = ['calm', 'warm', 'suspenseful', 'playful', 'epic', 'documentary'] as const;

interface Props {
  projectId: string;
  presetId: PresetId;
  mode: Mode;
  onGenerated(script: string): void;
}

export default function AiScriptWriter({ projectId, presetId, mode, onGenerated }: Props) {
  const [topic, setTopic] = useState('');
  const [minutes, setMinutes] = useState(5);
  const [tone, setTone] = useState<string>('warm');
  const [facts, setFacts] = useState<'facts' | 'fiction'>('fiction');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WriteScriptResult | null>(null);

  const estimate = useAiEstimate('script-writer', {
    projectId,
    topic,
    minutes,
    tone,
    facts,
    presetId,
    mode,
  } satisfies ScriptWriterInput);

  const generate = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await getApi().ai.writeScript({ projectId, topic, minutes, tone, facts, presetId, mode });
      if (!response.ok) {
        setError(response.error.message);
        return;
      }
      setResult(response.value);
      onGenerated(response.value.script);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('writer.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{t('writer.title')}</CardTitle>
          <p className="mt-1 max-w-2xl text-xs text-text-muted">{t('writer.lede')}</p>
        </div>
        <CostBadge estimate={estimate} testId="cost-badge-writer" />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_auto_auto_auto] sm:items-end">
        <label className={LABEL}>
          {t('writer.topic')}
          <input
            type="text"
            className={FIELD}
            value={topic}
            placeholder={t('writer.topicPlaceholder')}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
        <label className={LABEL}>
          {t('writer.minutes')}
          <input
            type="number"
            min={1}
            max={30}
            step={1}
            className={`${FIELD} w-24`}
            value={minutes}
            onChange={(e) => setMinutes(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
          />
        </label>
        <label className={LABEL}>
          {t('writer.tone')}
          <select className={FIELD} value={tone} onChange={(e) => setTone(e.target.value)}>
            {TONES.map((value) => (
              <option key={value} value={value}>
                {t(`tone.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          {t('writer.facts')}
          <select
            className={FIELD}
            value={facts}
            onChange={(e) => setFacts(e.target.value === 'facts' ? 'facts' : 'fiction')}
          >
            <option value="facts">{t('writer.facts.facts')}</option>
            <option value="fiction">{t('writer.facts.fiction')}</option>
          </select>
        </label>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          data-testid="writer-generate"
          onClick={() => void generate()}
          disabled={busy || !topic.trim() || estimate?.available === false}
        >
          {busy ? t('writer.generating') : t('writer.generate')}
        </Button>
        {estimate?.available === false && (
          <span className="text-xs text-warning dark:text-warning">{t('ai.errorHint')}</span>
        )}
      </div>

      {error && (
        <p
          role="alert"
          data-testid="writer-error"
          className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger dark:bg-danger/10 dark:text-danger"
        >
          {error}
        </p>
      )}

      {result && (
        <div
          data-testid="writer-result"
          className="mt-3 rounded-lg bg-surface-raised p-3 text-xs text-text-muted dark:bg-surface/60 dark:text-text-muted"
        >
          <p className="font-medium text-success dark:text-success">{t('writer.done')}</p>
          <p className="mt-1">
            {t('ai.providerLine', { provider: result.call.provider, model: result.call.model })} ·{' '}
            {t('ai.actualCost', { amount: formatUsd(result.call.cost.actual) })} ·{' '}
            {t('ai.duration', { seconds: (result.call.durationMs / 1000).toFixed(1) })}
          </p>
          {result.repaired && result.repairNote && <p className="mt-1">{result.repairNote}</p>}
          {result.diagnostics.filter((d) => d.severity !== 'info').length > 0 && (
            <p className="mt-1 text-warning dark:text-warning">
              {t('writer.problems', {
                count: result.diagnostics.filter((d) => d.severity !== 'info').length,
              })}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
