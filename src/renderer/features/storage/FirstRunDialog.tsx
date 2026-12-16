import { useEffect, useState } from 'react';
import type { StorageSnapshot } from '../../../shared/paths';
import type { VulkanProbeInfo } from '../../../shared/tiers';
import { SAMPLE_PROJECTS, type SampleMode } from '../../../core/onboarding/samples';
import { getApi } from '../../lib/bridge';
import { t } from '../../i18n';
import Button from '../../components/Button';
import { Icon } from '../../components/Icon';
import { formatBytes } from './format';

/**
 * 3-step first-run welcome:
 * 1) Check my PC (data folder + hardware probe)
 * 2) Choose how to make videos (Local, Cloud, or Director Studio)
 * 3) Try the 1-minute sample
 */
export default function FirstRunDialog() {
  const api = getApi();
  const [snapshot, setSnapshot] = useState<StorageSnapshot | null>(null);
  const [probe, setProbe] = useState<VulkanProbeInfo | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<SampleMode>('local');
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [sampleLoaded, setSampleLoaded] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    api.storage
      .snapshot()
      .then((next) => {
        if (mounted) setSnapshot(next);
      })
      .catch(() => {
        if (mounted) setSnapshot(null);
      });
    api.tiers
      .probe()
      .then((next) => {
        if (mounted) setProbe(next);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [api]);

  if (done || !snapshot || !snapshot.firstRun) return null;

  const choose = async () => {
    const result = await api.storage.chooseRoot();
    if (result.canceled || !result.path) return;
    setChosen(result.path);
    setError(null);
  };

  const finish = async (root: string | null) => {
    setSaving(true);
    try {
      const result = await api.storage.completeFirstRun(root);
      if (!result.ok) {
        setError(result.error ?? t('settings.saveFailed'));
        return;
      }
      if (mode === 'local' || mode === 'cloud') {
        await api.settings.update({ installMode: mode }).catch(() => undefined);
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const activeSample = SAMPLE_PROJECTS.find((s) => s.mode === mode) ?? SAMPLE_PROJECTS[0];

  const loadSample = async () => {
    try {
      await api.studio.create({
        title: activeSample.title,
        type: activeSample.mode === 'studio' ? 'short' : 'standalone',
      });
      setSampleLoaded(`Loaded "${activeSample.title}"!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create sample project.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-run-title"
      data-testid="first-run"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="max-h-[calc(100vh-2rem)] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-overlay">
        <ol className="mb-5 grid grid-cols-3 gap-2" aria-label="Welcome steps">
          {['Check my PC', 'Choose a mode', 'Try a sample'].map((label, index) => (
            <li key={label} aria-current={step === index + 1 ? 'step' : undefined}
              className={`border-b-2 px-1 pb-2 text-caption ${step === index + 1 ? 'border-primary font-semibold text-primary' : 'border-border text-text-muted'}`}>
              {index + 1}. {label}
            </li>
          ))}
        </ol>

        <div className="mt-2 flex items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-contrast">
            <Icon name="folder" className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 id="first-run-title" className="text-title font-semibold tracking-tight">
              {t('firstRun.title')}
            </h2>
            <p className="mt-1 text-sm leading-6 text-text-muted">{t('firstRun.body')}</p>
          </div>
        </div>

        {step === 1 && (
          <div data-testid="welcome-step-1" className="mt-4 space-y-3">
            <dl className="space-y-2 rounded-lg bg-surface-raised p-3 text-xs dark:bg-surface">
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-text-muted">{t('storage.defaultRoot')}</dt>
                <dd className="break-all font-mono text-text-muted">{snapshot.defaultRoot}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wide text-text-muted">{t('storage.total')}</dt>
                <dd className="font-mono text-text-muted">{formatBytes(snapshot.totalBytes)}</dd>
              </div>
              {probe && (
                <div>
                  <dt className="text-[11px] uppercase tracking-wide text-text-muted">PC Hardware Check</dt>
                  <dd className="text-text-muted">
                    {Math.round(probe.ramMb / 1024)} GB RAM · {probe.cpuThreads} CPU threads ·{' '}
                    {probe.supported ? `Vulkan (${probe.deviceName ?? 'GPU'})` : 'CPU mode'}
                  </dd>
                </div>
              )}
            </dl>
            {chosen && (
              <p
                data-testid="first-run-chosen"
                className="break-all rounded-lg bg-primary/10 px-3 py-2 font-mono text-xs text-primary"
              >
                {t('firstRun.chosen', { path: chosen })}
              </p>
            )}
          </div>
        )}

        {step === 2 && (
          <div data-testid="welcome-step-2" className="mt-4 grid gap-2 text-xs">
            {(
              [
                { id: 'local', label: 'Local / Budget Mode ($0 API)', desc: 'Run on your PC with CPU/Vulkan and Edge TTS.' },
                { id: 'cloud', label: 'Cloud Mode (Fastest)', desc: 'Connect OpenAI, Gemini, ElevenLabs, or Runway keys.' },
                { id: 'studio', label: 'Director Studio (Multi-Scene)', desc: 'Use @tag consistency libraries, story bible, and screening room.' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`welcome-mode-${opt.id}`}
                aria-pressed={mode === opt.id}
                onClick={() => setMode(opt.id)}
                className={`rounded-lg border p-3 text-left ${
                  mode === opt.id ? 'border-primary bg-primary/10' : 'border-border'
                }`}
              >
                <div className="font-semibold text-text">{opt.label}</div>
                <div className="mt-0.5 text-text-muted">{opt.desc}</div>
              </button>
            ))}
          </div>
        )}

        {step === 3 && (
          <div data-testid="welcome-step-3" className="mt-4 space-y-2 rounded-lg border border-border p-3 text-xs">
            <div className="font-semibold text-text">{activeSample.title}</div>
            <div className="text-[11px] text-primary">
              {activeSample.durationLabel} · {activeSample.estimatedCloudUsd}
            </div>
            <p className="text-text-muted">{activeSample.description}</p>
            <Button variant="default" data-testid="welcome-load-sample" onClick={() => void loadSample()}>
              Load 1-minute sample project
            </Button>
            {sampleLoaded && <p className="text-success">{sampleLoaded}</p>}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {step === 1 ? (
            <>
              <Button data-testid="first-run-choose" variant="ghost" onClick={() => void choose()}>
                {t('firstRun.choose')}
              </Button>
              <Button data-testid="first-run-default" variant="ghost" onClick={() => void finish(null)} disabled={saving}>
                {t('firstRun.default')}
              </Button>
              <Button
                data-testid="first-run-continue"
                variant="primary"
                onClick={() => void finish(chosen)}
                disabled={saving || !chosen}
              >
                {t('firstRun.keep')}
              </Button>
              <Button data-testid="welcome-next-1" variant="default" onClick={() => setStep(2)}>
                Next: Mode
              </Button>
            </>
          ) : step === 2 ? (
            <>
              <Button variant="ghost" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button data-testid="welcome-next-2" variant="primary" onClick={() => setStep(3)}>
                Next: 1-Min Sample
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button data-testid="welcome-finish" variant="primary" onClick={() => void finish(chosen)} disabled={saving}>
                Start Creating
              </Button>
            </>
          )}
        </div>
        <p className="mt-3 text-right text-[11px] text-text-muted">{t('firstRun.hint')}</p>
      </div>
    </div>
  );
}
