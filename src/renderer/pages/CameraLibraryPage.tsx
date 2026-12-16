import { useCallback, useEffect, useState } from 'react';
import {
  CAMERA_MOVEMENTS,
  CAMERA_PACINGS,
  CAMERA_SHOT_SIZES,
  CAMERA_STYLES,
  type CameraMovementPath,
  type CameraPacing,
  type CameraPreset,
  type CameraPresetProposal,
  type CameraShotSize,
  type CameraStyle,
  type VideoCameraControlMapping,
} from '../../shared/libraries';
import { getApi } from '../lib/bridge';
import { PageHeader, Card, CardTitle } from '../components/Page';
import Button from '../components/Button';

const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-2 text-sm dark:border-border dark:bg-surface dark:text-text';

const VIDEO_MODELS = [
  'gemini-omni-1.2-flash',
  'comfy:video_wan22_5b_ti2v',
  'comfy:video_wan22_14b_i2v',
  'fal-ai/kling-video',
  'veo-3.1-generate-preview',
];

export default function CameraLibraryPage() {
  const api = getApi();
  const [presets, setPresets] = useState<CameraPreset[]>([]);
  const [styleFilter, setStyleFilter] = useState<CameraStyle | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Preset editor state
  const [name, setName] = useState('');
  const [style, setStyle] = useState<CameraStyle>('Cinematic');
  const [shotSize, setShotSize] = useState<CameraShotSize>('medium');
  const [lensAngle, setLensAngle] = useState('35mm · eye-level');
  const [movementPath, setMovementPath] = useState<CameraMovementPath>('push-in');
  const [pacing, setPacing] = useState<CameraPacing>('measured');
  const [description, setDescription] = useState('');
  const [promptSnippet, setPromptSnippet] = useState('');

  // AI proposal state
  const [aiStyle, setAiStyle] = useState<CameraStyle>('Anime');
  const [aiIntent, setAiIntent] = useState('');
  const [proposal, setProposal] = useState<CameraPresetProposal | null>(null);
  const [proposing, setProposing] = useState(false);

  // Video model mapping preview state
  const [targetModel, setTargetModel] = useState(VIDEO_MODELS[0]!);
  const [mapping, setMapping] = useState<VideoCameraControlMapping | null>(null);

  const load = useCallback(async () => {
    const list = await api.camera.list({
      style: styleFilter,
      query: query.trim() || undefined,
    });
    setPresets(list);
  }, [api, styleFilter, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectPreset = async (preset: CameraPreset) => {
    setSelectedId(preset.id);
    setName(preset.name);
    setStyle(preset.style);
    setShotSize(preset.shotSize);
    setLensAngle(preset.lensAngle);
    setMovementPath(preset.movementPath);
    setPacing(preset.pacing);
    setDescription(preset.description);
    setPromptSnippet(preset.promptSnippet);
    setError(null);
    setStatus(null);
    const mapped = await api.camera.mapToModel({ presetId: preset.id, modelId: targetModel });
    setMapping(mapped);
  };

  useEffect(() => {
    if (!selectedId) return;
    void api.camera.mapToModel({ presetId: selectedId, modelId: targetModel }).then(setMapping);
  }, [api, selectedId, targetModel]);

  const resetForm = () => {
    setSelectedId(null);
    setName('');
    setStyle('Cinematic');
    setShotSize('medium');
    setLensAngle('35mm · eye-level');
    setMovementPath('push-in');
    setPacing('measured');
    setDescription('');
    setPromptSnippet('');
    setMapping(null);
    setError(null);
    setStatus(null);
  };

  const save = async () => {
    setError(null);
    setStatus(null);
    if (!name.trim()) {
      setError('Preset name is required.');
      return;
    }
    const res = await api.camera.save({
      id: selectedId ?? undefined,
      name: name.trim(),
      style,
      shotSize,
      lensAngle,
      movementPath,
      pacing,
      description,
      promptSnippet,
      source: 'user',
      approved: true,
    });
    if (!res.ok || !res.preset) {
      setError(res.error ?? 'Could not save preset.');
      return;
    }
    setStatus(`Saved "${res.preset.name}".`);
    await selectPreset(res.preset);
    await load();
  };

  const remove = async (id: string) => {
    await api.camera.remove(id);
    if (selectedId === id) resetForm();
    await load();
  };

  const propose = async () => {
    setProposing(true);
    setError(null);
    try {
      const res = await api.camera.propose({ style: aiStyle, intent: aiIntent });
      setProposal(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI proposal failed.');
    } finally {
      setProposing(false);
    }
  };

  const approveProposal = async () => {
    if (!proposal) return;
    const res = await api.camera.save({
      ...proposal.preset,
      source: 'ai',
      approved: true,
    });
    if (res.ok && res.preset) {
      setStatus(`Approved and saved AI preset "${res.preset.name}".`);
      setProposal(null);
      await selectPreset(res.preset);
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Camera Angle Library"
          lede="Style-organized camera presets (Cinematic, Cartoon, Anime, Donghua) with AI JSON proposals, video-model control mapping, and one-click Scene Breakdown integration."
        />
        <Button variant="primary" onClick={resetForm}>
          New Preset
        </Button>
      </div>

      <Card>
        <CardTitle>AI Preset Proposal (Schema-Validated JSON)</CardTitle>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            aria-label="Proposal style"
            value={aiStyle}
            onChange={(e) => setAiStyle(e.target.value as CameraStyle)}
            className="rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text"
          >
            {CAMERA_STYLES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input
            aria-label="Scene intent for AI proposal"
            value={aiIntent}
            onChange={(e) => setAiIntent(e.target.value)}
            placeholder="Describe the shot mood or action (e.g. rooftop duel reveal)..."
            className="min-w-[260px] flex-1 rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text"
          />
          <Button onClick={() => void propose()} disabled={proposing}>
            {proposing ? 'Proposing…' : 'Propose Preset'}
          </Button>
        </div>

        {proposal && (
          <div className="mt-4 rounded-xl border border-primary/40 bg-primary/5 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">
                {proposal.preset.name} ({proposal.preset.style})
              </div>
              <div className="text-text-muted">
                {proposal.provider} · {proposal.model}
              </div>
            </div>
            <p className="mt-1 text-text-muted">{proposal.rationale}</p>
            <pre className="mt-2 overflow-x-auto rounded bg-black/5 p-2 font-mono text-[11px] dark:bg-black/30">
              {JSON.stringify(proposal.preset, null, 2)}
            </pre>
            <div className="mt-3 flex gap-2">
              <Button onClick={() => void approveProposal()}>Approve & Save</Button>
              <Button variant="ghost" onClick={() => setProposal(null)}>
                Discard
              </Button>
            </div>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Search Camera Angle Library"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search preset, lens, movement, pacing..."
          className="w-72 rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text"
        />
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setStyleFilter('all')}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium ${styleFilter === 'all' ? 'bg-primary text-primary-contrast' : 'bg-surface-raised text-text-muted'}`}
          >
            All Styles
          </button>
          {CAMERA_STYLES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStyleFilter(s)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${styleFilter === s ? 'bg-primary text-primary-contrast' : 'bg-surface-raised text-text-muted'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="studio-split">
        <div className="space-y-2">
          <div className="studio-section-header"><CardTitle>Camera presets ({presets.length})</CardTitle></div>
          {presets.map((preset) => (
            <div
              key={preset.id}
              role="button"
              tabIndex={0}
              onClick={() => void selectPreset(preset)}
              onKeyDown={(e) => e.key === 'Enter' && void selectPreset(preset)}
              className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                selectedId === preset.id
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-white hover:border-primary/50 dark:border-border dark:bg-surface'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{preset.name}</span>
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">
                      {preset.style}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-text-muted">
                    {preset.shotSize} · {preset.lensAngle} · {preset.movementPath} · {preset.pacing}
                  </div>
                </div>
                {preset.source !== 'builtin' && (
                  <Button
                    variant="ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      void remove(preset.id);
                    }}
                  >
                    Delete
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="studio-pin space-y-4">
          <Card>
            <CardTitle>{selectedId ? 'Edit Camera Preset' : 'New Camera Preset'}</CardTitle>
            {error && <p className="mt-2 text-xs text-danger">{error}</p>}
            {status && <p className="mt-2 text-xs text-success">{status}</p>}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium">
                Preset Name
                <input
                  className={`${FIELD} mt-1`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Anamorphic Hero Push"
                />
              </label>
              <label className="block text-xs font-medium">
                Style
                <select
                  className={`${FIELD} mt-1`}
                  value={style}
                  onChange={(e) => setStyle(e.target.value as CameraStyle)}
                >
                  {CAMERA_STYLES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium">
                Shot Size
                <select
                  className={`${FIELD} mt-1`}
                  value={shotSize}
                  onChange={(e) => setShotSize(e.target.value as CameraShotSize)}
                >
                  {CAMERA_SHOT_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium">
                Lens / Angle
                <input
                  className={`${FIELD} mt-1`}
                  value={lensAngle}
                  onChange={(e) => setLensAngle(e.target.value)}
                  placeholder="35mm · low-angle"
                />
              </label>
              <label className="block text-xs font-medium">
                Movement Path
                <select
                  className={`${FIELD} mt-1`}
                  value={movementPath}
                  onChange={(e) => setMovementPath(e.target.value as CameraMovementPath)}
                >
                  {CAMERA_MOVEMENTS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium">
                Pacing
                <select
                  className={`${FIELD} mt-1`}
                  value={pacing}
                  onChange={(e) => setPacing(e.target.value as CameraPacing)}
                >
                  {CAMERA_PACINGS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="mt-3 block text-xs font-medium">
              Description
              <input
                className={`${FIELD} mt-1`}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <label className="mt-3 block text-xs font-medium">
              Prompt Snippet
              <textarea
                className={`${FIELD} mt-1`}
                rows={2}
                value={promptSnippet}
                onChange={(e) => setPromptSnippet(e.target.value)}
              />
            </label>

            <div className="mt-4">
              <Button onClick={() => void save()}>Save Preset</Button>
            </div>
          </Card>

          {mapping && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Video Model Camera Control Mapping</CardTitle>
                <select
                  aria-label="Target video model"
                  value={targetModel}
                  onChange={(e) => setTargetModel(e.target.value)}
                  className="rounded-lg border border-border bg-white px-2.5 py-1 text-xs dark:border-border dark:bg-surface dark:text-text"
                >
                  {VIDEO_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              {mapping.warnings.length > 0 && (
                <div className="mt-2 space-y-1 text-xs text-warning">
                  {mapping.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
              <div className="mt-2 text-xs text-text-muted">
                Provider: <strong>{mapping.provider}</strong> · Status:{' '}
                <strong>{mapping.modelStatus}</strong> · FFmpeg fallback:{' '}
                <code>{mapping.ffmpegFallbackMove}</code>
              </div>
              <pre className="mt-2 overflow-x-auto rounded bg-black/5 p-2.5 font-mono text-[11px] dark:bg-black/30">
                {JSON.stringify(mapping.cameraControls, null, 2)}
              </pre>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
