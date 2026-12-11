import { useState } from 'react';
import {
  STORY_INPUT_KINDS,
  type ChunkedTtsProgress,
  type GeneratedCastAndWorld,
  type NovelEditChatResult,
  type Part4AssetsState,
  type ProjectSetupInput,
  type SceneBreakdown,
  type ScreenplayDraft,
  type StoryBibleDraft,
  type StoryInputKind,
} from '../../../shared/director';
import type { NovelChapter } from '../../../shared/libraries';
import type { CompiledRenderResult, ScenePreflight } from '../../../shared/compiler';
import { PROJECT_TYPE_LABEL, STUDIO_PROJECT_TYPES, type StudioProjectType } from '../../../shared/studio';
import { getApi } from '../../lib/bridge';
import Button from '../../components/Button';
import { Card, CardTitle } from '../../components/Page';

const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text';

const DIRECTOR_MODELS: Record<string, string[]> = {
  openai: ['gpt-6.1-terra', 'gpt-4o'],
  anthropic: ['claude-sonnet-4-6', 'claude-opus-4-6'],
  gemini: ['gemini-4-hydrogen', 'gemini-2.5-pro'],
  openrouter: ['deepseek/deepseek-chat', 'anthropic/claude-sonnet-4-6'],
  'ollama-local': ['llama3.1:8b', 'qwen2.5:14b'],
};

const STORY_KIND_LABEL: Record<StoryInputKind, string> = {
  description: 'Description',
  lore: 'World Lore',
  partial_script: 'Partial Script',
  transcript: 'Pasted / Uploaded Transcript',
};

export interface DirectorWorkflowPanelProps {
  onProjectCreated?(projectId: string): void;
}

export default function DirectorWorkflowPanel({ onProjectCreated }: DirectorWorkflowPanelProps) {
  const api = getApi();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Part 1: Setup state
  const [directorProvider, setDirectorProvider] = useState('openai');
  const [directorModel, setDirectorModel] = useState(DIRECTOR_MODELS.openai![0]!);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<StudioProjectType>('series');
  const [seasons, setSeasons] = useState(1);
  const [parts, setParts] = useState(1);
  const [episodesPerSeason, setEpisodesPerSeason] = useState(10);
  const [sceneFrameMode, setSceneFrameMode] = useState<2 | 3>(2);
  const [genresText, setGenresText] = useState('Drama, Mystery');
  const [visualStyle, setVisualStyle] = useState('Cinematic');
  const [culturalVersion, setCulturalVersion] = useState('Global');
  const [storyInputKind, setStoryInputKind] = useState<StoryInputKind>('description');
  const [storyInputText, setStoryInputText] = useState('');
  const [transcriptRightsConfirmed, setTranscriptRightsConfirmed] = useState(false);

  const [projectId, setProjectId] = useState<string | null>(null);
  const [bible, setBible] = useState<StoryBibleDraft | null>(null);

  // Part 2: Cast & World state
  const [generated, setGenerated] = useState<GeneratedCastAndWorld | null>(null);

  // Part 3: Novelisation, Chunked TTS & AI Chat Diff Review state
  const [seasonNumber, setSeasonNumber] = useState(1);
  const [episodeNumber, setEpisodeNumber] = useState(1);
  const [episodeTitle, setEpisodeTitle] = useState('Episode 1');
  const [chapter, setChapter] = useState<NovelChapter | null>(null);
  const [ttsProgress, setTtsProgress] = useState<ChunkedTtsProgress | null>(null);
  const [chatInstruction, setChatInstruction] = useState('');
  const [editProposal, setEditProposal] = useState<NovelEditChatResult | null>(null);

  const currentSetup = (): ProjectSetupInput => ({
    directorProvider,
    directorModel,
    title: title.trim() || 'Untitled Project',
    type,
    seasons,
    parts,
    episodesPerSeason,
    sceneFrameMode,
    genres: genresText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    visualStyle,
    culturalVersion,
    storyInputKind,
    storyInputText,
    transcriptRightsConfirmed,
  });

  const handleGenerateBible = async () => {
    setError(null);
    setStatus(null);
    if (storyInputKind === 'transcript' && !transcriptRightsConfirmed) {
      setError('Please confirm the transcript rights notice before continuing.');
      return;
    }
    setBusy('bible');
    try {
      const res = await api.director.generateBible(currentSetup());
      if (!res.ok || !res.bible || !res.projectId) {
        setError(res.error ?? 'Failed to generate Story Bible.');
        return;
      }
      setProjectId(res.projectId);
      setBible(res.bible);
      setStatus(`Story Bible draft generated (${res.bible.provider} · ${res.bible.model}).`);
      onProjectCreated?.(res.projectId);
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateEntities = async () => {
    if (!projectId || !bible) return;
    setError(null);
    setStatus(null);
    setBusy('entities');
    try {
      const res = await api.director.generateEntities({
        projectId,
        setup: currentSetup(),
        bible,
      });
      if (!res.ok || !res.generated) {
        setError(res.error ?? 'Failed to generate entities.');
        return;
      }
      setGenerated(res.generated);
      setStep(2);
      setStatus('Generated schema-validated cast and world entities for review.');
    } finally {
      setBusy(null);
    }
  };

  const handleApproveEntities = async () => {
    if (!projectId || !generated) return;
    setError(null);
    setStatus(null);
    setBusy('approve');
    try {
      const res = await api.director.approveEntities({ projectId, generated });
      if (!res.ok || !res.result) {
        setError(res.error ?? 'Approval failed.');
        return;
      }
      setStatus(
        `Approved! Created folder tree, master .docx (${res.result.docxPath}), and registered ${res.result.registeredCount} entities in Consistency Library.`,
      );
      setStep(3);
    } finally {
      setBusy(null);
    }
  };

  const handleNovelise = async () => {
    if (!projectId) return;
    setError(null);
    setStatus(null);
    setBusy('novelise');
    try {
      const res = await api.director.noveliseEpisode({
        projectId,
        projectTitle: title.trim() || 'Untitled Project',
        seasonNumber,
        episodeNumber,
        title: episodeTitle.trim() || `Episode ${episodeNumber}`,
        chunks: 3,
        directorProvider,
        directorModel,
      });
      if (!res.ok || !res.chapter) {
        setError(res.error ?? 'Novelisation failed.');
        return;
      }
      setChapter(res.chapter);
      setEditProposal(null);
      setStatus(
        `Novelised "${res.chapter.title}" (v${res.chapter.version}) in ${res.chunksGenerated ?? 3} chunks → Novel Library & Novel/.`,
      );
    } finally {
      setBusy(null);
    }
  };

  const handleChunkedTts = async (resume = false) => {
    if (!chapter) return;
    setError(null);
    setStatus(null);
    setBusy('tts');
    try {
      const res = await api.director.ttsChunked({
        chapterId: chapter.id,
        resumeFrom: resume ? ttsProgress : null,
      });
      if (!res.ok || !res.progress) {
        setError(res.error ?? 'Chunked TTS failed.');
        return;
      }
      setTtsProgress(res.progress);
      const updated = await api.novels.get(chapter.id);
      if (updated) setChapter(updated);
      setStatus(
        `Chunked TTS complete (${res.progress.completedChunks}/${res.progress.totalChunks} chunks) → ${res.progress.outputPath ?? 'Audio/'}`,
      );
    } finally {
      setBusy(null);
    }
  };

  const handleChatEdit = async () => {
    if (!chapter || !chatInstruction.trim()) return;
    setError(null);
    setBusy('chat');
    try {
      const res = await api.director.chatEditNovel({
        chapterId: chapter.id,
        instruction: chatInstruction,
        currentText: chapter.text,
        directorProvider,
        directorModel,
      });
      if (!res.ok || !res.result) {
        setError(res.error ?? 'Edit proposal failed.');
        return;
      }
      setEditProposal(res.result);
    } finally {
      setBusy(null);
    }
  };

  const applyEditProposal = async () => {
    if (!chapter || !editProposal) return;
    const saved = await api.novels.save({
      id: chapter.id,
      projectId: chapter.projectId,
      projectTitle: chapter.projectTitle,
      seasonNumber: chapter.seasonNumber,
      chapterNumber: chapter.chapterNumber,
      title: chapter.title,
      text: editProposal.proposedText,
      regenerate: true,
      note: `AI Chat Edit: ${chatInstruction.slice(0, 60)}`,
    });
    if (saved.ok && saved.chapter) {
      setChapter(saved.chapter);
      setEditProposal(null);
      setChatInstruction('');
      setStatus(`Applied edit as v${saved.chapter.version} (previous version archived).`);
    }
  };

  // Part 4 state
  const [imageModel, setImageModel] = useState('flux2-klein');
  const [ttsVoice, setTtsVoice] = useState('en-US-AriaNeural');
  const [assetsState, setAssetsState] = useState<Part4AssetsState | null>(null);

  // Part 5 state
  const [screenplay, setScreenplay] = useState<ScreenplayDraft | null>(null);
  const [screenplayInstruction, setScreenplayInstruction] = useState('');
  const [screenplayProposal, setScreenplayProposal] = useState<NovelEditChatResult | null>(null);

  // Part 6 state
  const [breakdown, setBreakdown] = useState<SceneBreakdown | null>(null);
  const [part7Unlocked, setPart7Unlocked] = useState(false);

  // Part 7 state (Prompt Compiler & Adapter Preflight)
  const [videoModel, setVideoModel] = useState('gemini-omni-1.2-flash');
  const [preflights, setPreflights] = useState<ScenePreflight[] | null>(null);
  const [dryRunScene, setDryRunScene] = useState<number | null>(null);
  const [renderResult, setRenderResult] = useState<CompiledRenderResult | null>(null);

  const handleCompilePreflight = async () => {
    if (!projectId || !breakdown) return;
    setError(null);
    setBusy('preflight');
    try {
      const res = await api.compiler.preflight({
        projectId,
        breakdown,
        modelId: videoModel,
      });
      if (!res.ok || !res.preflights) {
        setError(res.error ?? 'Preflight compilation failed.');
        return;
      }
      setPreflights(res.preflights);
      setStatus(`Compiled ${res.preflights.length} scene preflight(s) for ${videoModel}.`);
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitCompiled = async () => {
    if (!projectId || !breakdown) return;
    setError(null);
    setBusy('submit');
    try {
      const res = await api.compiler.submit({
        projectId,
        breakdown,
        modelId: videoModel,
      });
      if (!res.ok || !res.result) {
        setError(res.error ?? 'Video job submission failed.');
        return;
      }
      setRenderResult(res.result);
      setStatus(`Job ${res.result.jobId} completed → ${res.result.finalStitchedPath}`);
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateAssets = async () => {
    if (!projectId) return;
    setError(null);
    setStatus(null);
    setBusy('assets');
    try {
      const res = await api.director.generateAssets({
        projectId,
        imageModel,
        ttsVoice,
      });
      if (!res.ok || !res.state) {
        setError(res.error ?? 'Failed to generate consistency assets.');
        return;
      }
      setAssetsState(res.state);
      setStatus(`Generated ${res.state.items.length} consistency sheets & voice samples.`);
    } finally {
      setBusy(null);
    }
  };

  const handleApproveAssets = async () => {
    if (!projectId || !assetsState) return;
    setError(null);
    setBusy('approve-assets');
    try {
      const res = await api.director.approveAssets({ projectId, state: assetsState });
      if (!res.ok || !res.state) {
        setError(res.error ?? 'Asset approval failed.');
        return;
      }
      setAssetsState(res.state);
      setStatus(`Part 4 approved & synced ${res.syncedCount ?? 0} entities to Consistency Library.`);
    } finally {
      setBusy(null);
    }
  };

  const handleConvertScreenplay = async () => {
    if (!projectId || !chapter) return;
    setError(null);
    setBusy('screenplay');
    try {
      const res = await api.director.convertScreenplay({
        projectId,
        chapterId: chapter.id,
        directorProvider,
        directorModel,
      });
      if (!res.ok || !res.screenplay) {
        setError(res.error ?? 'Screenplay conversion failed.');
        return;
      }
      setScreenplay(res.screenplay);
      setScreenplayProposal(null);
      setStatus(`Converted chapter to screenplay → ${res.screenplay.scriptFilePath}`);
    } finally {
      setBusy(null);
    }
  };

  const handleScreenplayChatEdit = async () => {
    if (!projectId || !screenplay || !screenplayInstruction.trim()) return;
    setError(null);
    setBusy('screenplay-chat');
    try {
      const res = await api.director.chatEditScreenplay({
        projectId,
        instruction: screenplayInstruction,
        currentText: screenplay.screenplayText,
        directorProvider,
        directorModel,
      });
      if (!res.ok || !res.result) {
        setError(res.error ?? 'Screenplay edit proposal failed.');
        return;
      }
      setScreenplayProposal(res.result);
    } finally {
      setBusy(null);
    }
  };

  const handleRecreateEpisode = async () => {
    if (!projectId) return;
    setError(null);
    setBusy('recreate');
    try {
      const res = await api.director.recreateEpisode({
        projectId,
        projectTitle: title.trim() || 'Untitled Project',
        seasonNumber,
        episodeNumber,
        title: episodeTitle.trim() || `Episode ${episodeNumber}`,
        chunks: 3,
        directorProvider,
        directorModel,
      });
      if (!res.ok || !res.chapter || !res.screenplay) {
        setError(res.error ?? 'Recreate episode failed.');
        return;
      }
      setChapter(res.chapter);
      setScreenplay(res.screenplay);
      setScreenplayProposal(null);
      setStatus(`Recreated episode via Part 3 generator (v${res.chapter.version}, previous archived) & updated screenplay.`);
    } finally {
      setBusy(null);
    }
  };

  const handleBreakdownScenes = async () => {
    if (!projectId || !screenplay) return;
    setError(null);
    setBusy('breakdown');
    try {
      const res = await api.director.breakdownScenes({
        projectId,
        screenplayText: screenplay.screenplayText,
        sceneFrameMode,
        directorProvider,
        directorModel,
      });
      if (!res.ok || !res.breakdown) {
        setError(res.error ?? 'Scene breakdown failed.');
        return;
      }
      setBreakdown(res.breakdown);
      setStatus(`Broken down into ${res.breakdown.scenes.length} schema-validated scenes (${sceneFrameMode}-frame mode).`);
    } finally {
      setBusy(null);
    }
  };

  const handleRenderKeyframes = async () => {
    if (!projectId || !breakdown) return;
    setError(null);
    setBusy('keyframes');
    try {
      const res = await api.director.renderKeyframes({
        projectId,
        breakdown,
        part4Approved: Boolean(assetsState?.approved),
        imageModel,
      });
      if (!res.ok || !res.breakdown) {
        setError(res.error ?? 'Keyframe rendering failed.');
        return;
      }
      setBreakdown(res.breakdown);
      setStatus(`Rendered ${res.renderedCount ?? 0} keyframe images using approved consistency sheets.`);
    } finally {
      setBusy(null);
    }
  };

  const handleApproveBreakdown = async () => {
    if (!projectId || !breakdown) return;
    setError(null);
    setBusy('approve-breakdown');
    try {
      const res = await api.director.approveBreakdown({ projectId, breakdown });
      if (!res.ok || !res.breakdown) {
        setError(res.error ?? 'Approval failed.');
        return;
      }
      setBreakdown(res.breakdown);
      setPart7Unlocked(Boolean(res.canStartPart7 && assetsState?.approved));
      setStatus('Part 6 Scene Breakdown approved! Part 7 gate evaluated.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Director Studio Workflow (Parts 1–7 Pipeline)</CardTitle>
          <p className="mt-0.5 text-xs text-text-muted">
            Director LLM only writes and plans — never generates images, audio, or video.
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {([1, 2, 3, 4, 5, 6, 7] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStep(s)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                step === s ? 'bg-primary text-primary-contrast' : 'bg-surface-raised text-text-muted'
              }`}
            >
              Part {s}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mt-3 text-xs text-danger">{error}</p>}
      {status && <p className="mt-3 text-xs text-success">{status}</p>}

      {step === 1 && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium">
              Director LLM Provider
              <select
                aria-label="Director LLM Provider"
                className={`${FIELD} mt-1`}
                value={directorProvider}
                onChange={(e) => {
                  const p = e.target.value;
                  setDirectorProvider(p);
                  setDirectorModel(DIRECTOR_MODELS[p]?.[0] ?? 'default');
                }}
              >
                {Object.keys(DIRECTOR_MODELS).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium">
              Director LLM Model
              <select
                aria-label="Director LLM Model"
                className={`${FIELD} mt-1`}
                value={directorModel}
                onChange={(e) => setDirectorModel(e.target.value)}
              >
                {(DIRECTOR_MODELS[directorProvider] ?? ['default']).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium">
              Project Title
              <input
                className={`${FIELD} mt-1`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. The Jade Lantern"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-5">
            <label className="block text-xs font-medium">
              Type
              <select
                className={`${FIELD} mt-1`}
                value={type}
                onChange={(e) => setType(e.target.value as StudioProjectType)}
              >
                {STUDIO_PROJECT_TYPES.map((tKey) => (
                  <option key={tKey} value={tKey}>
                    {PROJECT_TYPE_LABEL[tKey]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium">
              Seasons
              <input
                type="number"
                min={1}
                className={`${FIELD} mt-1`}
                value={seasons}
                onChange={(e) => setSeasons(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="block text-xs font-medium">
              Parts
              <input
                type="number"
                min={1}
                className={`${FIELD} mt-1`}
                value={parts}
                onChange={(e) => setParts(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="block text-xs font-medium">
              Episodes / Season
              <input
                type="number"
                min={1}
                className={`${FIELD} mt-1`}
                value={episodesPerSeason}
                onChange={(e) => setEpisodesPerSeason(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="block text-xs font-medium">
              Scene Frame Mode
              <select
                aria-label="Scene Frame Mode"
                className={`${FIELD} mt-1`}
                value={sceneFrameMode}
                onChange={(e) => setSceneFrameMode(Number(e.target.value) === 3 ? 3 : 2)}
              >
                <option value={2}>2 frames (Start / End)</option>
                <option value={3}>3 frames (Start / Mid / End)</option>
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium">
              Genres (comma-separated)
              <input
                className={`${FIELD} mt-1`}
                value={genresText}
                onChange={(e) => setGenresText(e.target.value)}
              />
            </label>
            <label className="block text-xs font-medium">
              Visual Style
              <input
                className={`${FIELD} mt-1`}
                value={visualStyle}
                onChange={(e) => setVisualStyle(e.target.value)}
              />
            </label>
            <label className="block text-xs font-medium">
              Cultural Version
              <input
                className={`${FIELD} mt-1`}
                value={culturalVersion}
                onChange={(e) => setCulturalVersion(e.target.value)}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium">
              Story Input Type
              <select
                aria-label="Story Input Type"
                className={`${FIELD} mt-1`}
                value={storyInputKind}
                onChange={(e) => setStoryInputKind(e.target.value as StoryInputKind)}
              >
                {STORY_INPUT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {STORY_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-medium">
            Story Input ({STORY_KIND_LABEL[storyInputKind]})
            <textarea
              rows={4}
              className={`${FIELD} mt-1`}
              value={storyInputText}
              onChange={(e) => setStoryInputText(e.target.value)}
              placeholder="Paste description, lore, partial script, or transcript..."
            />
          </label>

          {storyInputKind === 'transcript' && (
            <label className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
              <input
                type="checkbox"
                checked={transcriptRightsConfirmed}
                onChange={(e) => setTranscriptRightsConfirmed(e.target.checked)}
              />
              <span>
                Rights notice: I confirm I own or have permission to adapt this pasted/uploaded
                transcript.
              </span>
            </label>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy !== null} onClick={() => void handleGenerateBible()}>
              {busy === 'bible' ? 'Generating Story Bible…' : 'Generate Story Bible Draft'}
            </Button>
            {bible && (
              <Button variant="default" disabled={busy !== null} onClick={() => void handleGenerateEntities()}>
                {busy === 'entities' ? 'Generating Cast & World…' : 'Next: Generate Cast & World (JSON)'}
              </Button>
            )}
          </div>

          {bible && (
            <div className="rounded-lg border border-border/80 bg-surface-raised/50 p-3 text-xs">
              <div className="font-semibold">Schema-Validated Story Bible Draft</div>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-xs">{bible.rawText}</pre>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="mt-4 space-y-3">
          {!generated ? (
            <p className="text-xs text-text-muted">
              Generate a Story Bible in Part 1 first, then click &ldquo;Generate Cast &amp; World&rdquo;.
            </p>
          ) : (
            <>
              <div className="text-xs font-semibold">
                Editable Review — Characters ({generated.characters.length})
              </div>
              <div className="space-y-3">
                {generated.characters.map((ch, idx) => (
                  <div key={idx} className="rounded-lg border border-border/80 p-3 text-xs">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        className={FIELD}
                        aria-label={`Character ${idx + 1} name`}
                        value={ch.name}
                        onChange={(e) => {
                          const next = [...generated.characters];
                          next[idx] = { ...ch, name: e.target.value };
                          setGenerated({ ...generated, characters: next });
                        }}
                      />
                      <input
                        className={`${FIELD} font-mono`}
                        value={ch.tag}
                        onChange={(e) => {
                          const next = [...generated.characters];
                          next[idx] = { ...ch, tag: e.target.value };
                          setGenerated({ ...generated, characters: next });
                        }}
                      />
                      <input
                        className={FIELD}
                        value={ch.role}
                        onChange={(e) => {
                          const next = [...generated.characters];
                          next[idx] = { ...ch, role: e.target.value };
                          setGenerated({ ...generated, characters: next });
                        }}
                      />
                    </div>
                    <textarea
                      rows={2}
                      className={`${FIELD} mt-2`}
                      value={ch.bio}
                      onChange={(e) => {
                        const next = [...generated.characters];
                        next[idx] = { ...ch, bio: e.target.value };
                        setGenerated({ ...generated, characters: next });
                      }}
                    />
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <input
                        className={FIELD}
                        value={ch.face}
                        onChange={(e) => {
                          const next = [...generated.characters];
                          next[idx] = { ...ch, face: e.target.value };
                          setGenerated({ ...generated, characters: next });
                        }}
                        placeholder="Face details"
                      />
                      <input
                        className={FIELD}
                        value={ch.attire}
                        onChange={(e) => {
                          const next = [...generated.characters];
                          next[idx] = { ...ch, attire: e.target.value };
                          setGenerated({ ...generated, characters: next });
                        }}
                        placeholder="Attire"
                      />
                      <input
                        className={FIELD}
                        value={ch.voicePrompt}
                        onChange={(e) => {
                          const next = [...generated.characters];
                          next[idx] = { ...ch, voicePrompt: e.target.value };
                          setGenerated({ ...generated, characters: next });
                        }}
                        placeholder="Voice profile"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="text-xs text-text-muted">
                World entities: {generated.places.length} places · {generated.buildings.length}{' '}
                buildings · {generated.objects.length} objects · {generated.tools.length} tools
              </div>

              <Button variant="primary" disabled={busy !== null} onClick={() => void handleApproveEntities()}>
                {busy === 'approve'
                  ? 'Approving…'
                  : 'Approve: Create Folders, Master .docx & Register in Consistency Library'}
              </Button>
            </>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-medium">
              Season #
              <input
                type="number"
                min={1}
                className={`${FIELD} mt-1`}
                value={seasonNumber}
                onChange={(e) => setSeasonNumber(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="block text-xs font-medium">
              Episode #
              <input
                type="number"
                min={1}
                className={`${FIELD} mt-1`}
                value={episodeNumber}
                onChange={(e) => setEpisodeNumber(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="block text-xs font-medium">
              Episode Title
              <input
                className={`${FIELD} mt-1`}
                value={episodeTitle}
                onChange={(e) => setEpisodeTitle(e.target.value)}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={!projectId || busy !== null}
              onClick={() => void handleNovelise()}
            >
              {busy === 'novelise' ? 'Novelising (Chunked)…' : 'Novelise Episode (Chunked)'}
            </Button>
            {chapter && (
              <>
                <Button
                  variant="default"
                  disabled={busy !== null}
                  onClick={() => void handleChunkedTts(false)}
                >
                  {busy === 'tts' ? 'Synthesizing Chunks…' : 'Produce Chunked TTS Audio'}
                </Button>
                {ttsProgress && ttsProgress.status !== 'done' && (
                  <Button variant="default" onClick={() => void handleChunkedTts(true)}>
                    Resume TTS ({ttsProgress.completedChunks}/{ttsProgress.totalChunks})
                  </Button>
                )}
              </>
            )}
          </div>

          {ttsProgress && (
            <div className="text-xs text-text-muted">
              TTS Progress: {ttsProgress.completedChunks}/{ttsProgress.totalChunks} sentence chunks{' '}
              {ttsProgress.outputPath ? `→ ${ttsProgress.outputPath}` : ''}
            </div>
          )}

          {chapter && (
            <div className="space-y-3 rounded-lg border border-border/80 p-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>
                  {chapter.title} (v{chapter.version})
                </span>
                {chapter.audioPath && (
                  <span className="font-mono text-[11px] text-text-muted">{chapter.audioPath}</span>
                )}
              </div>
              <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap font-sans text-xs">
                {chapter.text}
              </pre>

              <div className="border-t border-border/70 pt-3">
                <div className="text-xs font-semibold">In-App AI Edit Chat (Diff Review)</div>
                <div className="mt-2 flex gap-2">
                  <input
                    aria-label="Targeted edit instruction"
                    className={FIELD}
                    value={chatInstruction}
                    onChange={(e) => setChatInstruction(e.target.value)}
                    placeholder="Request a targeted edit (e.g. heighten tension in paragraph 2)..."
                  />
                  <Button disabled={busy !== null} onClick={() => void handleChatEdit()}>
                    Propose Edit
                  </Button>
                </div>

                {editProposal && (
                  <div className="mt-3 space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="font-semibold">
                        Diff Preview (+{editProposal.stats.added} / -{editProposal.stats.removed})
                      </span>
                      <div className="flex gap-2">
                        <Button variant="primary" onClick={() => void applyEditProposal()}>
                          Apply & Archive Old Version
                        </Button>
                        <Button variant="ghost" onClick={() => setEditProposal(null)}>
                          Discard
                        </Button>
                      </div>
                    </div>
                    <div className="max-h-40 overflow-y-auto rounded bg-black/5 p-2 font-mono text-[11px] dark:bg-black/30">
                      {editProposal.diff.map((line, i) => (
                        <div
                          key={i}
                          className={
                            line.type === 'add'
                              ? 'text-success'
                              : line.type === 'del'
                                ? 'text-danger'
                                : 'text-text-muted'
                          }
                        >
                          {line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  '}
                          {line.text}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {step === 4 && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium">
              Image Model (Consistency Sheets)
              <input
                className={`${FIELD} mt-1`}
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
              />
            </label>
            <label className="block text-xs font-medium">
              TTS Voice (Voices/ Samples)
              <input
                className={`${FIELD} mt-1`}
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={!projectId || busy !== null}
              onClick={() => void handleGenerateAssets()}
            >
              {busy === 'assets'
                ? 'Generating Sheets & Voice Samples…'
                : 'Generate Consistency Sheets & Voice Samples'}
            </Button>
            {assetsState && !assetsState.approved && (
              <Button
                variant="default"
                disabled={busy !== null}
                onClick={() => void handleApproveAssets()}
              >
                Approve Part 4 Assets & Sync to Consistency Library
              </Button>
            )}
          </div>

          {assetsState && (
            <div className="space-y-3">
              <div className="text-xs font-semibold">
                In-App Asset Gallery ({assetsState.items.length} items) ·{' '}
                {assetsState.approved ? 'Approved (Part 7 Gate 1/2 Passed)' : 'Pending Approval'}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {assetsState.items.map((item) => (
                  <div key={item.entityId} className="rounded-lg border border-border/80 p-3 text-xs">
                    <div className="flex items-center justify-between font-medium">
                      <span>
                        {item.name} ({item.tag})
                      </span>
                      <span className="text-text-muted">{item.type}</span>
                    </div>
                    {item.imageDataUrl && (
                      <img
                        src={item.imageDataUrl}
                        alt={item.name}
                        className="mt-2 h-24 w-24 rounded border border-border object-cover"
                      />
                    )}
                    <div className="mt-1 truncate font-mono text-[11px] text-text-muted">
                      {item.imagePath}
                    </div>
                    {item.voiceAudioDataUrl && (
                      <audio controls className="mt-2 w-full" src={item.voiceAudioDataUrl} />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {step === 5 && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={!projectId || !chapter || busy !== null}
              onClick={() => void handleConvertScreenplay()}
            >
              {busy === 'screenplay' ? 'Converting…' : 'Convert Novel to Screenplay'}
            </Button>
            <Button
              variant="default"
              disabled={!projectId || busy !== null}
              onClick={() => void handleRecreateEpisode()}
            >
              {busy === 'recreate' ? 'Recreating via Part 3…' : 'Recreate Episode (Loops to Part 3)'}
            </Button>
            {screenplay && !screenplay.approved && (
              <Button
                variant="default"
                onClick={() => {
                  setScreenplay({ ...screenplay, approved: true });
                  setStatus('Screenplay approved! Ready for Part 6 Scene Breakdown.');
                }}
              >
                Approve Screenplay
              </Button>
            )}
          </div>

          {screenplay && (
            <div className="space-y-3 rounded-lg border border-border/80 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold">
                <span>
                  {screenplay.title} — Screenplay{' '}
                  {screenplay.approved ? '(Approved)' : '(Draft)'}
                </span>
                <span className="font-mono text-[11px] text-text-muted">
                  {screenplay.scriptFilePath}
                </span>
              </div>
              <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap font-mono text-[11px]">
                {screenplay.screenplayText}
              </pre>

              <div className="border-t border-border/70 pt-3">
                <div className="font-semibold">Screenplay AI Edit Chat</div>
                <div className="mt-2 flex gap-2">
                  <input
                    aria-label="Screenplay edit instruction"
                    className={FIELD}
                    value={screenplayInstruction}
                    onChange={(e) => setScreenplayInstruction(e.target.value)}
                    placeholder="Request targeted screenplay edit..."
                  />
                  <Button disabled={busy !== null} onClick={() => void handleScreenplayChatEdit()}>
                    Propose Screenplay Edit
                  </Button>
                </div>
                {screenplayProposal && (
                  <div className="mt-2 space-y-2 rounded border border-primary/40 bg-primary/5 p-2">
                    <div className="flex justify-between">
                      <span>
                        Diff (+{screenplayProposal.stats.added} / -
                        {screenplayProposal.stats.removed})
                      </span>
                      <Button
                        variant="primary"
                        onClick={() => {
                          setScreenplay({
                            ...screenplay,
                            screenplayText: screenplayProposal.proposedText,
                          });
                          setScreenplayProposal(null);
                          setScreenplayInstruction('');
                        }}
                      >
                        Apply Screenplay Edit
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {step === 6 && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={!projectId || !screenplay || busy !== null}
              onClick={() => void handleBreakdownScenes()}
            >
              {busy === 'breakdown'
                ? 'Breaking Down Scenes…'
                : `Break Script into Scenes (${sceneFrameMode}-frame)`}
            </Button>
            {breakdown && (
              <>
                <Button
                  variant="default"
                  disabled={!assetsState?.approved || busy !== null}
                  onClick={() => void handleRenderKeyframes()}
                >
                  {busy === 'keyframes'
                    ? 'Rendering Keyframes…'
                    : 'Render Keyframes (Using Approved Sheets)'}
                </Button>
                <Button
                  variant="default"
                  disabled={busy !== null}
                  onClick={() => void handleApproveBreakdown()}
                >
                  Approve Scene Breakdown (Gate for Part 7)
                </Button>
              </>
            )}
          </div>

          {!assetsState?.approved && (
            <p className="text-xs text-warning">
              Asset-First Gate: Approve Part 4 consistency assets before rendering keyframes or
              starting Part 7.
            </p>
          )}

          {part7Unlocked && (
            <p className="text-xs font-semibold text-success">
              Part 4 &amp; Part 6 Approved — Ready for Part 7!
            </p>
          )}

          {breakdown && (
            <div className="space-y-3">
              {breakdown.scenes.map((sc) => (
                <div key={sc.sceneIndex} className="rounded-lg border border-border/80 p-3 text-xs">
                  <div className="font-semibold">
                    Scene {sc.sceneIndex}: {sc.title}
                  </div>
                  <div className="mt-1 grid gap-1 text-text-muted sm:grid-cols-2">
                    <div>Camera: {sc.cameraAngle}</div>
                    <div>Movement: {sc.cameraMovement}</div>
                    <div>Place: {sc.place}</div>
                    <div>Lighting: {sc.lightingAndShadows}</div>
                    <div>Weather: {sc.weather}</div>
                    <div>Background: {sc.backgroundActivity}</div>
                  </div>
                  <div className="mt-1">Behavior: {sc.characterBehavior}</div>
                  <div className="mt-2 space-y-1">
                    {sc.keyframePrompts.map((kf) => (
                      <div key={kf.slot} className="rounded bg-surface-raised/60 px-2 py-1">
                        <strong>[{kf.slot}]</strong> {kf.prompt}
                        {kf.imagePath && (
                          <span className="ml-2 font-mono text-[10px] text-success">
                            ✓ {kf.imagePath}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {step === 7 && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs font-medium">
              Target Video Model
              <select
                aria-label="Target Video Model"
                className={`${FIELD} mt-1`}
                value={videoModel}
                onChange={(e) => setVideoModel(e.target.value)}
              >
                <option value="gemini-omni-1.2-flash">gemini-omni-1.2-flash</option>
                <option value="comfy:video_wan22_5b_ti2v">comfy:video_wan22_5b_ti2v</option>
                <option value="comfy:video_wan22_14b_i2v">comfy:video_wan22_14b_i2v</option>
                <option value="fal-ai/kling-v2-master">fal-ai/kling-v2-master</option>
                <option value="fal-ai/luma-ray-2">fal-ai/luma-ray-2</option>
              </select>
            </label>
            <Button
              variant="primary"
              disabled={!projectId || !breakdown || busy !== null}
              onClick={() => void handleCompilePreflight()}
            >
              {busy === 'preflight' ? 'Compiling…' : 'Compile Preflight'}
            </Button>
            <Button
              variant="default"
              disabled={!part7Unlocked || !breakdown || busy !== null}
              onClick={() => void handleSubmitCompiled()}
            >
              {busy === 'submit' ? 'Submitting…' : 'Submit Video Job'}
            </Button>
          </div>

          {!part7Unlocked && (
            <p className="text-xs text-warning">
              Approve Part 4 Consistency Assets and Part 6 Scene Breakdown before submitting Part 7.
            </p>
          )}

          {preflights && (
            <div className="space-y-3">
              {preflights.map((pf) => (
                <div key={pf.sceneIndex} className="rounded-lg border border-border/80 p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold">
                      Scene {pf.sceneIndex}: {pf.title}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-text-muted">
                        Est: \${pf.estimatedCostUsd.toFixed(2)}
                      </span>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setDryRunScene((cur) => (cur === pf.sceneIndex ? null : pf.sceneIndex))
                        }
                      >
                        Dry run
                      </Button>
                    </div>
                  </div>
                  <div className="mt-1 text-text-muted">
                    Mode: <strong>{pf.frameMode}</strong> · Audio: <strong>{pf.audioStrategy}</strong>{' '}
                    · {pf.durationSec}s · {pf.resolution} ({pf.aspect})
                  </div>
                  <p className="mt-1.5 rounded bg-surface-raised/60 p-2 font-mono text-[11px]">
                    {pf.compiledPrompt}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {pf.attachedAssets.map((a) => (
                      <span
                        key={a.entityId}
                        className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary"
                      >
                        {a.modelToken} ({a.name}
                        {a.voiceAudioPath ? ' +voice' : ''})
                      </span>
                    ))}
                    {pf.droppedAssets.map((d) => (
                      <span
                        key={d.entityId}
                        className="rounded bg-warning/15 px-1.5 py-0.5 text-[11px] text-warning"
                        title={d.reason}
                      >
                        Dropped {d.originalTag}: {d.reason}
                      </span>
                    ))}
                  </div>
                  {pf.warnings.length > 0 && (
                    <div className="mt-1 text-[11px] text-warning">
                      {pf.warnings.join(' · ')}
                    </div>
                  )}
                  {dryRunScene === pf.sceneIndex && (
                    <pre
                      data-testid={`dry-run-json-${pf.sceneIndex}`}
                      className="mt-2 overflow-x-auto rounded bg-black/5 p-2 font-mono text-[11px] dark:bg-black/30"
                    >
                      {JSON.stringify(pf.exactRequestPayload, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}

          {renderResult && (
            <div className="rounded-lg border border-success/40 bg-success/10 p-3 text-xs">
              Final stitched output: <code>{renderResult.finalStitchedPath}</code> (
              {renderResult.sceneResults.length} scene(s))
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
