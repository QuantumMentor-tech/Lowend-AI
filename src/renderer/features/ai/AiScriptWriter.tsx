import { useState } from 'react';
import type { ScriptWriterBrief, ScriptWriterInput, WriteScriptResult } from '../../../shared/providers';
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

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10 };

function inspectBrief(topic: string) {
  const duration = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]*(minutes?|mins?|seconds?|secs?)\b/i.exec(topic);
  const rawLength = duration ? NUMBER_WORDS[duration[1]!.toLowerCase()] ?? Number(duration[1]) : null;
  const minutes = rawLength === null ? null : /^s/i.test(duration![2]!) ? rawLength / 60 : rawLength;
  const tone = TONES.find((value) => new RegExp('\\b' + value + '\\b', 'i').test(topic));
  const suppliedScript = /\[IMG\s*:/i.test(topic) && /\[(?:TITLE|CAST|PLACE)\s*:/i.test(topic);
  const hasStoryDetails = /\b(?:scene\s+(?:\d+|one|two|three|opens|takes place)|must|should end|set in|takes place|before (?:sunset|sunrise|midnight)|ends with)\b/i.test(topic);
  return { minutes: minutes && minutes > 0 ? Math.max(0.5, Math.min(30, minutes)) : null,
    tone, suppliedScript, hasStoryDetails };
}

interface Clarification {
  initial: ScriptWriterBrief;
  minutes: boolean;
  tone: boolean;
  story: boolean;
}

interface Props {
  projectId: string;
  presetId: PresetId;
  mode: Mode;
  draftBrief?: ScriptWriterBrief;
  onGenerated(script: string, brief: ScriptWriterBrief): void;
}

export default function AiScriptWriter({ projectId, presetId, mode, draftBrief, onGenerated }: Props) {
  const [topic, setTopic] = useState(draftBrief?.topic ?? '');
  const [minutes, setMinutes] = useState(draftBrief?.minutes ?? 5);
  const [durationPicked, setDurationPicked] = useState(Boolean(draftBrief));
  const [tone, setTone] = useState(draftBrief?.tone ?? 'warm');
  const [tonePicked, setTonePicked] = useState(Boolean(draftBrief));
  const [facts, setFacts] = useState<ScriptWriterBrief['facts']>(draftBrief?.facts ?? 'fiction');
  const [storyConstraint, setStoryConstraint] = useState(draftBrief?.storyConstraint ?? '');
  const [review, setReview] = useState<Clarification | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WriteScriptResult | null>(null);

  const details = inspectBrief(topic);
  const brief: ScriptWriterBrief = {
    topic: topic.trim(),
    minutes: durationPicked ? minutes : details.minutes ?? minutes,
    tone: tonePicked ? tone : details.tone ?? tone,
    facts,
    storyConstraint: storyConstraint.trim() || undefined,
  };
  const request: ScriptWriterInput = { ...brief, projectId, presetId, mode };
  const estimate = useAiEstimate('script-writer', request);
  const noProvider = estimate?.available === false;

  const questions = details.suppliedScript || draftBrief?.topic === brief.topic ? null : {
    initial: brief,
    minutes: !durationPicked && details.minutes === null,
    tone: !tonePicked && !details.tone,
    story: !details.hasStoryDetails && !brief.storyConstraint,
  };
  const needsReview = Boolean(questions && (questions.minutes || questions.tone || questions.story));

  const pickDuration = (value: string) => {
    if (!Number.isFinite(Number(value)) || !value) return;
    setDurationPicked(true);
    setMinutes(Math.max(0.5, Math.min(30, Number(value))));
  };
  const pickTone = (value: string) => {
    setTonePicked(true);
    setTone(value);
  };

  const generate = async (selectedBrief = brief) => {
    if (noProvider || busy || !selectedBrief.topic) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await getApi().ai.writeScript({ ...request, ...selectedBrief });
      if (!response.ok) {
        setError(response.error.message);
        return;
      }
      setResult(response.value);
      setReview(null);
      setMinutes(selectedBrief.minutes);
      setTone(selectedBrief.tone);
      setStoryConstraint(selectedBrief.storyConstraint ?? '');
      onGenerated(response.value.script, selectedBrief);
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
            disabled={busy}
            onChange={(event) => {
              if (topic.trim() === draftBrief?.topic || review) {
                setDurationPicked(false);
                setTonePicked(false);
              }
              setTopic(event.target.value);
              setStoryConstraint('');
              setReview(null);
              setError(null);
            }}
          />
        </label>
        <label className={LABEL}>
          {t('writer.minutes')}
          <input
            type="number"
            min={0.5}
            max={30}
            step="any"
            className={`${FIELD} w-24`}
            value={brief.minutes}
            onChange={(event) => pickDuration(event.target.value)}
          />
        </label>
        <label className={LABEL}>
          {t('writer.tone')}
          <select className={FIELD} value={brief.tone} onChange={(event) => pickTone(event.target.value)}>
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
          onClick={() => {
            if (questions && needsReview) {
              setReview(questions);
              setError(null);
            } else {
              void generate();
            }
          }}
          disabled={busy || Boolean(review) || !brief.topic || (noProvider && !needsReview)}
        >
          {busy ? t('writer.generating') : t('writer.generate')}
        </Button>
        {noProvider && (
          <span className="text-xs text-warning dark:text-warning">{t('ai.errorHint')}</span>
        )}
      </div>

      {review && (
        <fieldset data-testid="writer-clarification" className="mt-3 space-y-3 rounded-lg border border-border p-3">
          <legend className="px-1 text-sm font-medium">{t('writer.clarify')}</legend>
          <p className="text-xs text-text-muted">{t('writer.clarifyIntro')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {review.minutes && (
              <label className={LABEL}>
                {t('writer.clarifyMinutes')}
                <input type="number" min={0.5} max={30} step="any" className={FIELD}
                  value={brief.minutes} onChange={(event) => pickDuration(event.target.value)} />
              </label>
            )}
            {review.tone && (
              <label className={LABEL}>
                {t('writer.clarifyTone')}
                <select className={FIELD} value={brief.tone} onChange={(event) => pickTone(event.target.value)}>
                  {TONES.map((value) => <option key={value} value={value}>{t(`tone.${value}`)}</option>)}
                </select>
              </label>
            )}
            {review.story && (
              <label className={`${LABEL} sm:col-span-2`}>
                {t('writer.clarifyStory')}
                <textarea className={FIELD} rows={2} maxLength={1000} value={storyConstraint}
                  placeholder={t('writer.clarifyStoryPlaceholder')} onChange={(event) => setStoryConstraint(event.target.value)} />
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" data-testid="writer-clarify-write" disabled={busy || noProvider} onClick={() => void generate()}>
              {busy ? t('writer.generating') : t('writer.clarifyWrite')}
            </Button>
            <Button variant="ghost" data-testid="writer-clarify-skip" disabled={busy || noProvider} onClick={() => void generate(review.initial)}>
              {t('writer.clarifySkip')}
            </Button>
          </div>
        </fieldset>
      )}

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
