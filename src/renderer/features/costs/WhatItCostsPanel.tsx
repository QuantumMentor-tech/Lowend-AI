import { useMemo, useState } from 'react';
import { estimateWhatItCosts, type CostMode } from '../../../core/onboarding/costs';
import { Card, CardTitle } from '../../components/Page';
import InAppTip from '../../components/InAppTip';

/**
 * "What it costs" interactive explainer comparing Local ($0), Hybrid, and Cloud builds
 * with live low–high USD estimates.
 */
export default function WhatItCostsPanel() {
  const [durationMinutes, setDurationMinutes] = useState(2);
  const [scenesCount, setScenesCount] = useState(8);
  const [resolution, setResolution] = useState<'720p' | '1080p'>('1080p');
  const [mode, setMode] = useState<CostMode>('hybrid');

  const comparisons = useMemo(
    () =>
      (['local', 'hybrid', 'cloud'] as const).map((m) =>
        estimateWhatItCosts({ durationMinutes, scenesCount, resolution, mode: m }),
      ),
    [durationMinutes, scenesCount, resolution],
  );

  const selected = comparisons.find((c) => c.mode === mode) ?? comparisons[1];

  return (
    <Card className="mb-4" data-testid="what-it-costs-panel">
      <CardTitle>What it costs — Local vs Cloud</CardTitle>
      <p className="mt-1 text-xs text-text-muted">
        Local runs cost $0.00 in API fees (using your CPU/GPU and disk). Cloud runs bill per token, image, or video
        second directly from your connected provider account.
      </p>

      <div className="mt-3">
        <InAppTip
          id="what-it-costs"
          title="Keep cloud bills predictable"
          body="Run a 1-minute Preview first, enable the +20% Cost Guard below, or generate keyframes in Hybrid mode."
        />
      </div>

      <div
        data-testid="what-it-costs-estimator"
        className="grid gap-3 rounded-lg border border-border bg-background p-3 sm:grid-cols-4"
      >
        <label className="text-xs">
          <span className="block text-[11px] uppercase tracking-wide text-text-muted">Duration (min)</span>
          <input
            type="number"
            min={0.5}
            max={60}
            step={0.5}
            data-testid="cost-duration-input"
            value={durationMinutes}
            onChange={(e) => setDurationMinutes(Number(e.target.value) || 1)}
            className="mt-1 w-full rounded border border-border bg-surface px-2 py-1 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="block text-[11px] uppercase tracking-wide text-text-muted">Scenes</span>
          <input
            type="number"
            min={1}
            max={200}
            data-testid="cost-scenes-input"
            value={scenesCount}
            onChange={(e) => setScenesCount(Number(e.target.value) || 1)}
            className="mt-1 w-full rounded border border-border bg-surface px-2 py-1 text-sm"
          />
        </label>
        <label className="text-xs">
          <span className="block text-[11px] uppercase tracking-wide text-text-muted">Resolution</span>
          <select
            data-testid="cost-resolution-select"
            value={resolution}
            onChange={(e) => setResolution(e.target.value === '720p' ? '720p' : '1080p')}
            className="mt-1 w-full rounded border border-border bg-surface px-2 py-1 text-sm"
          >
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
          </select>
        </label>
        <label className="text-xs">
          <span className="block text-[11px] uppercase tracking-wide text-text-muted">Mode</span>
          <select
            data-testid="cost-mode-select"
            value={mode}
            onChange={(e) => setMode(e.target.value as CostMode)}
            className="mt-1 w-full rounded border border-border bg-surface px-2 py-1 text-sm"
          >
            <option value="local">Local (Free)</option>
            <option value="hybrid">Hybrid</option>
            <option value="cloud">Full Cloud</option>
          </select>
        </label>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {comparisons.map((c) => (
          <div
            key={c.mode}
            data-testid={`cost-card-${c.mode}`}
            className={`rounded-lg border p-3 text-xs ${
              c.mode === mode ? 'border-primary bg-primary/5' : 'border-border/70'
            }`}
          >
            <div className="font-semibold uppercase tracking-wide text-text">{c.mode}</div>
            <div className="mt-1 text-base font-bold text-primary">
              ${c.totalUsd[0].toFixed(2)} – ${c.totalUsd[1].toFixed(2)}
            </div>
            <div className="mt-1 text-[11px] text-text-muted">
              Script: ${c.scriptAndPlanUsd[0].toFixed(2)}–${c.scriptAndPlanUsd[1].toFixed(2)} · Audio: $
              {c.voiceAndAudioUsd[0].toFixed(2)}–${c.voiceAndAudioUsd[1].toFixed(2)} · Visuals: $
              {c.visualsAndVideoUsd[0].toFixed(2)}–${c.visualsAndVideoUsd[1].toFixed(2)}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-text-muted">{selected.summary}</p>
    </Card>
  );
}
