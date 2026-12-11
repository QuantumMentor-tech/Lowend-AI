import { useCallback, useEffect, useState } from 'react';
import type { EvalRunRecord, EvalScriptSpec } from '../../shared/eval';
import { getApi } from '../lib/bridge';
import Button from '../components/Button';
import { Card, CardTitle, PageHeader } from '../components/Page';

export default function DevEvalPage() {
  const api = getApi();
  const [scripts, setScripts] = useState<EvalScriptSpec[]>([]);
  const [runs, setRuns] = useState<EvalRunRecord[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [appVersion, setAppVersion] = useState('0.2.0');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [sc, r] = await Promise.all([api.eval.scripts(), api.eval.listRuns()]);
    setScripts(sc);
    setRuns(r);
    if (r.length > 0) setSelectedRunId((cur) => cur ?? r[0]!.id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;

  const runSuite = async () => {
    setBusy(true);
    try {
      const created = await api.eval.runSuite({ appVersion: appVersion.trim() || '0.2.0' });
      setRuns((prev) => [created, ...prev]);
      setSelectedRunId(created.id);
    } finally {
      setBusy(false);
    }
  };

  const updateReview = async (
    entryId: string,
    status: 'pending' | 'pass' | 'fail',
    notes: string,
  ) => {
    if (!activeRun) return;
    const updated = await api.eval.updateReview({
      runId: activeRun.id,
      entryId,
      status,
      notes,
    });
    if (updated) {
      setRuns((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Internal Evaluation Suite"
          lede="Fixed 10-script evaluation, automatic quality checks, manual character/place contact-sheet review, and per-version regression tracking."
        />
        <div className="flex items-center gap-2">
          <input
            aria-label="App version tag"
            value={appVersion}
            onChange={(e) => setAppVersion(e.target.value)}
            className="w-28 rounded-lg border border-border bg-white px-2.5 py-1.5 font-mono text-xs dark:border-border dark:bg-surface dark:text-text"
          />
          <Button variant="primary" disabled={busy} onClick={() => void runSuite()}>
            {busy ? 'Running…' : 'Run 10-Script Evaluation'}
          </Button>
        </div>
      </div>

      <Card>
        <CardTitle>Fixed Test Scripts ({scripts.length})</CardTitle>
        <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
          {scripts.map((s) => (
            <div key={s.id} className="rounded border border-border/70 px-2.5 py-1.5">
              <div className="font-medium">{s.title}</div>
              <div className="text-[11px] text-text-muted">
                {s.mode} · {s.aspect} · {s.characters.join(', ')} · {s.places.join(', ')}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {runs.length > 0 && (
        <Card>
          <CardTitle>Stored Runs by App Version ({runs.length})</CardTitle>
          <div className="mt-2 flex flex-wrap gap-2">
            {runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRunId(r.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs ${
                  activeRun?.id === r.id
                    ? 'border-primary bg-primary/10 font-medium text-primary'
                    : 'border-border text-text-muted'
                }`}
              >
                v{r.appVersion} · Auto {r.autoPassed}/{r.autoTotal} · Manual {r.manualPassed}✓/{r.manualFailed}✗
              </button>
            ))}
          </div>
        </Card>
      )}

      {activeRun && (
        <>
          {activeRun.regressions.length > 0 && (
            <Card>
              <CardTitle>Regressions Detected vs Previous Version</CardTitle>
              <ul className="mt-2 list-disc pl-5 text-xs text-danger">
                {activeRun.regressions.map((reg, i) => (
                  <li key={i}>{reg}</li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardTitle>
              Automatic Checks — v{activeRun.appVersion} ({activeRun.autoPassed}/{activeRun.autoTotal} passed)
            </CardTitle>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-1.5 pr-3">Script</th>
                    <th className="py-1.5 pr-3">Pictures</th>
                    <th className="py-1.5 pr-3">Captions</th>
                    <th className="py-1.5 pr-3">Loudness</th>
                    <th className="py-1.5 pr-3">Black Frames</th>
                    <th className="py-1.5 pr-3">Aspect</th>
                    <th className="py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRun.scriptResults.map((res) => (
                    <tr key={res.scriptId} className="border-b border-border/50">
                      <td className="py-1.5 pr-3 font-medium">{res.title}</td>
                      <td className="py-1.5 pr-3">{res.checks.validPictures ? '✓' : '✗'}</td>
                      <td className="py-1.5 pr-3">
                        {res.checks.captionsAligned ? '✓' : '✗'} ({res.captionMaxDriftMs}ms)
                      </td>
                      <td className="py-1.5 pr-3">
                        {res.checks.audioLoudnessInRange ? '✓' : '✗'} ({res.loudnessLufs} LUFS)
                      </td>
                      <td className="py-1.5 pr-3">
                        {res.checks.noBlackFrames ? '✓' : '✗'} ({res.blackFrameCount})
                      </td>
                      <td className="py-1.5 pr-3">
                        {res.checks.correctAspectRatio ? '✓' : '✗'} ({res.aspectRatio})
                      </td>
                      <td className={`py-1.5 font-semibold ${res.passed ? 'text-success' : 'text-danger'}`}>
                        {res.passed ? 'PASS' : 'FAIL'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardTitle>
              Manual Consistency Review Sheet (Contact Sheets Across Scenes &amp; Episodes)
            </CardTitle>
            <div className="mt-3 space-y-2">
              {activeRun.contactSheet.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-medium">
                      {entry.name} ({entry.tag}) · {entry.entityType}
                    </div>
                    <div className="text-[11px] text-text-muted">
                      Appears in: {entry.appearances.join(', ')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      aria-label={`Notes for ${entry.tag}`}
                      value={entry.notes}
                      onChange={(e) => void updateReview(entry.id, entry.status, e.target.value)}
                      placeholder="Consistency notes..."
                      className="w-48 rounded border border-border bg-white px-2 py-1 text-xs dark:border-border dark:bg-surface dark:text-text"
                    />
                    <Button
                      variant={entry.status === 'pass' ? 'primary' : 'default'}
                      onClick={() => void updateReview(entry.id, 'pass', entry.notes)}
                    >
                      Pass
                    </Button>
                    <Button
                      variant={entry.status === 'fail' ? 'danger' : 'default'}
                      onClick={() => void updateReview(entry.id, 'fail', entry.notes)}
                    >
                      Fail
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
