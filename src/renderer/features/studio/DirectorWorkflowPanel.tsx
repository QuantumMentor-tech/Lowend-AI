import { useEffect, useState } from 'react';
import type { CatalogView } from '../../../shared/providers';
import {
  STORY_INPUT_KINDS,
  type ChunkedTtsProgress,
  type DirectorMediaStatus,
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
import { Card, CardTitle, DetailsSection, readableProviderError } from '../../components/Page';

const FIELD =
  'w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm dark:border-border dark:bg-surface dark:text-text';

const STORY_KIND_LABEL: Record<StoryInputKind, string> = {
  description: 'Description',
  lore: 'World Lore',
  partial_script: 'Partial Script',
  transcript: 'Pasted / Uploaded Transcript',
};

function usable(media?: DirectorMediaStatus): boolean {
  return media?.status === 'usable' || media?.status === 'user-supplied';
}

function mediaLabel(media?: DirectorMediaStatus): string {
  if (!media) return 'Not checked';
  switch (media.status) {
    case 'usable': return 'Ready';
    case 'user-supplied': return 'Imported';
    case 'placeholder': return 'Preview only';
    case 'failed': return 'Unavailable';
  }
}

export interface DirectorWorkflowPanelProps {
  onProjectCreated?(projectId: string): void;
}

export default function DirectorWorkflowPanel({ onProjectCreated }: DirectorWorkflowPanelProps) {
  const api = getApi();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6 | 7>(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ summary: string; detail?: string } | null>(null);
  const setStatus = (summary: string | null, detail?: string) => setNotice(summary ? { summary, detail } : null);

  // Part 1: Setup state
  const [catalog, setCatalog] = useState<CatalogView | null>(null);
  const [preferredWriter, setPreferredWriter] = useState('');
  const writers = catalog?.modelRouting?.llm;
  const writerOverride = writers?.options.find((offering) => offering.id === preferredWriter);
  const writer = writerOverride ?? writers?.options.find((offering) => offering.id === writers.selected);
  const directorProvider = writer?.provider ?? '';
  const directorModel = writer?.model ?? '';
  useEffect(() => {
    let active = true;
    void api.ai.catalog().then((view) => { if (active) setCatalog(view); }).catch(() => undefined);
    const stop = api.ai.onCatalogUpdated?.(setCatalog);
    return () => { active = false; stop?.(); };
  }, [api]);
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
  const [draftMode, setDraftMode] = useState<'provider' | 'source' | 'template' | undefined>();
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
      setStatus('Story Bible draft generated.', `${res.bible.provider} · ${res.bible.model}`);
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
      setStatus(res.generated.model.includes('template')
        ? 'Offline cast and world template. Replace the example entities with your story details before approval.'
        : 'Cast and world entities are ready for review.');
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
        `Cast and world approved. Saved ${res.result.registeredCount} entries to the Consistency Library.`,
        res.result.docxPath,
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
      setDraftMode(res.draftMode);
      setEditProposal(null);
      setStatus(
        `"${res.chapter.title}" was saved to the Novel Library.`,
        [`Version ${res.chapter.version} · ${res.chunksGenerated ?? 3} sections`, res.novelFilePath].filter(Boolean).join('\n'),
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
        setError(res.error ?? 'Could not create narration.');
        return;
      }
      setTtsProgress(res.progress);
      const updated = await api.novels.get(chapter.id);
      if (updated) setChapter(updated);
      setStatus(
        'Narration is ready.',
        res.progress.outputPath ?? undefined,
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
  const [savedProjects, setSavedProjects] = useState<Array<{ projectId: string; title: string }>>([]);
  const items = assetsState?.items ?? [];
  const imagesReady = items.filter((item) => usable(item.imageStatus)).length;
  const characters = items.filter((item) => item.type === 'character');
  const voicesReady = characters.filter((item) => usable(item.voiceStatus)).length;
  const readyToApprove = items.length > 0 && imagesReady === items.length && voicesReady === characters.length;

  useEffect(() => {
    if (step !== 1) return;
    void api?.studio?.list().then(setSavedProjects).catch(() => {});
  }, [api, step]);

  // Part 5 state
  const [screenplay, setScreenplay] = useState<ScreenplayDraft | null>(null);
  const [screenplayInstruction, setScreenplayInstruction] = useState('');
  const [screenplayProposal, setScreenplayProposal] = useState<NovelEditChatResult | null>(null);

  // Part 6 state
  const [breakdown, setBreakdown] = useState<SceneBreakdown | null>(null);
  const [part7Unlocked, setPart7Unlocked] = useState(false);

  // Part 7 state (Prompt Compiler & Adapter Preflight)
  const [preferredVideo, setPreferredVideo] = useState('');
  const videoRoutes = catalog?.modelRouting?.video;
  const routedVideo = videoRoutes?.options.find((offering) => offering.id === videoRoutes.selected);
  const videoModel = preferredVideo || routedVideo?.model || '';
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
      setStatus(`Checked ${res.preflights.length} scenes before generation.`, videoModel);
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
      setStatus('Video is ready.', `Job ${res.result.jobId}\n${res.result.finalStitchedPath}`);
    } finally {
      setBusy(null);
    }
  };

  const reopenAssets = async (id: string) => {
    const project = savedProjects.find((entry) => entry.projectId === id);
    if (!project) return;
    setBusy('reopen');
    setError(null);
    setStatus(null);
    try {
      const result = await api.director.generateAssets({ projectId: id, inspectOnly: true });
      if (!result.ok || !result.state) {
        setError(result.error ?? 'Could not open project media.');
        return;
      }
      setProjectId(id);
      setTitle(project.title);
      setBible(null);
      setGenerated(null);
      setChapter(null);
      setScreenplay(null);
      setBreakdown(result.breakdown ?? null);
      setPart7Unlocked(Boolean(result.state.approved && result.breakdown?.approved));
      setAssetsState(result.state);
      setStep(4);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not open project media.');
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
      setStatus('Consistency media checked. Review the usable files and any failures below.');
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
      setStatus(`Assets approved. Saved ${res.syncedCount ?? 0} entries to the Consistency Library.`);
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
      setStatus('Converted chapter to screenplay.', res.screenplay.scriptFilePath);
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
      setStatus(`Episode and screenplay updated. The previous draft was archived.`, `Version ${res.chapter.version}`);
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
      setStatus(`Created a breakdown for ${res.breakdown.scenes.length} scenes.`, `${sceneFrameMode} keyframes per scene`);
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
      setStatus(`${res.renderedCount ?? 0} usable keyframes out of ${res.breakdown.scenes.flatMap((scene) => scene.keyframePrompts).length}.`);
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
      setStatus('Scene Breakdown approved.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle>Director Studio</CardTitle>
          <p className="mt-0.5 text-xs text-text-muted">
            Plan a production from story bible through scene breakdown and build.
          </p>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Director stages">
          {([1, 2, 3, 4, 5, 6, 7] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={step === s}
              onClick={() => setStep(s)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                step === s ? 'bg-primary text-primary-contrast' : 'bg-surface-raised text-text-muted'
              }`}
            >
              {['Story Bible', 'Cast & World', 'Novel', 'Assets & Voices', 'Screenplay', 'Scene Breakdown', 'Build'][s - 1]}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-3 text-xs text-danger">
          <p role="alert">{readableProviderError(error)}</p>
          {readableProviderError(error) !== error && <DetailsSection label="Technical details" className="mt-2">
            <p className="whitespace-pre-wrap break-words">{error}</p>
          </DetailsSection>}
        </div>
      )}
      {notice && (
        <div className="mt-3 text-xs text-text-muted">
          <p role="status">{notice.summary}</p>
          {notice.detail && <DetailsSection label="Technical details" className="mt-1" testId="director-notice-details">
            <p className="whitespace-pre-wrap break-words font-mono">{notice.detail}</p>
          </DetailsSection>}
        </div>
      )}
      {chapter && (step === 3 || step === 5) && draftMode === 'source' &&
        <p className="mt-2 text-xs text-text-muted">Offline draft from the supplied story scenes.</p>}
      {chapter && (step === 3 || step === 5) && draftMode === 'template' &&
        <p className="mt-2 text-xs text-warning">Story template. Add source scenes to produce a draft of your story.</p>}

      {step === 1 && (
        <div className="mt-4 space-y-3">
          {savedProjects.length > 0 && (
            <label className="block text-xs font-medium">
              Open saved Director media
              <select className={`${FIELD} mt-1`} value="" disabled={busy !== null}
                onChange={(event) => void reopenAssets(event.target.value)}>
                <option value="">Choose a project</option>
                {savedProjects.map((project) => <option key={project.projectId} value={project.projectId}>{project.title}</option>)}
              </select>
            </label>
          )}
          <label className="block text-xs font-medium">
            Project Title
            <input className={`${FIELD} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. The Jade Lantern" />
          </label>
          <DetailsSection label="Writing model settings" testId="director-writing-model">
            <label className="block text-xs font-medium">
              Writing model
              <select
                aria-label="Director LLM Model"
                className={`${FIELD} mt-1`}
                value={writerOverride?.id ?? ''}
                onChange={(e) => setPreferredWriter(e.target.value)}
              >
                <option value="">{writer && !writerOverride ? `Automatic — ${writer.label}` : 'Automatic'}</option>
                {writers?.options.map((offering) => <option key={offering.id} value={offering.id}>{offering.label}</option>)}
              </select>
            </label>
          </DetailsSection>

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
                {busy === 'entities' ? 'Generating Cast & World…' : 'Next: Generate Cast & World'}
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
                  : 'Approve cast and world'}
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
              {busy === 'novelise' ? 'Novelising…' : 'Novelise Episode'}
            </Button>
            {chapter && (
              <>
                <Button
                  variant="default"
                  disabled={busy !== null}
                  onClick={() => void handleChunkedTts(false)}
                >
                  {busy === 'tts' ? 'Creating narration…' : 'Create narration'}
                </Button>
                {ttsProgress && ttsProgress.status !== 'done' && (
                  <Button variant="default" onClick={() => void handleChunkedTts(true)}>
                    Resume narration ({ttsProgress.completedChunks}/{ttsProgress.totalChunks})
                  </Button>
                )}
              </>
            )}
          </div>

          {ttsProgress && (
            <div className="text-xs text-text-muted">
              Narration progress: {ttsProgress.completedChunks}/{ttsProgress.totalChunks} sections
            </div>
          )}

          {chapter && (
            <div className="space-y-3 rounded-lg border border-border/80 p-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>
                  {chapter.title} (v{chapter.version})
                </span>
              </div>
              {chapter.audioPath && <DetailsSection label="Narration file">
                <p className="break-all font-mono text-xs text-text-muted">{chapter.audioPath}</p>
              </DetailsSection>}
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
          <DetailsSection label="Sheet and voice settings" testId="director-asset-settings">
            <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium">
              Image model for sheets
              <input
                className={`${FIELD} mt-1`}
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
              />
            </label>
            <label className="block text-xs font-medium">
              Voice for samples
              <input
                className={`${FIELD} mt-1`}
                value={ttsVoice}
                onChange={(e) => setTtsVoice(e.target.value)}
              />
            </label>
            </div>
          </DetailsSection>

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
                disabled={busy !== null || !readyToApprove}
                onClick={() => void handleApproveAssets()}
              >
                Approve sheets and voice samples
              </Button>
            )}
          </div>

          {assetsState && (
            <div className="space-y-3">
              <div className="text-xs font-semibold">
                Usable sheets {imagesReady}/{items.length} · Voice samples {voicesReady}/{characters.length} ·{' '}
                {assetsState.approved ? 'Approved' : 'Pending Approval'}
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
                    <div className="mt-1">Sheet · {mediaLabel(item.imageStatus)}</div>
                    {item.type === 'character' && <div className="mt-1">Voice · {mediaLabel(item.voiceStatus)}</div>}
                    {item.imageDataUrl && usable(item.imageStatus) && (
                      <img
                        src={item.imageDataUrl}
                        alt={item.name}
                        className="mt-2 h-24 w-24 rounded border border-border object-cover"
                      />
                    )}
                    <DetailsSection label="Asset details" className="mt-2">
                      {[item.imageStatus, item.voiceStatus].filter(Boolean).map((state, index) => (
                        <p key={index} className="break-words text-text-muted">{state?.provenance}{state?.detail ? ` · ${state.detail}` : ''}</p>
                      ))}
                      {item.imagePath && <p className="break-all font-mono text-text-muted">{item.imagePath}</p>}
                    </DetailsSection>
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
              </div>
              <DetailsSection label="Screenplay file">
                <p className="break-all font-mono text-text-muted">{screenplay.scriptFilePath}</p>
              </DetailsSection>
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
                  disabled={busy !== null || !assetsState?.approved || !breakdown.scenes.length ||
                    breakdown.scenes.some((scene) => scene.keyframePrompts.some((frame) => !usable(frame.imageStatus)))}
                  onClick={() => void handleApproveBreakdown()}
                >
                  Approve Scene Breakdown
                </Button>
              </>
            )}
          </div>

          {!assetsState?.approved && (
            <p className="text-xs text-warning">
              Approve the sheets and voice samples before rendering keyframes.
            </p>
          )}

          {part7Unlocked && (
            <p className="text-xs font-semibold text-success">
              Assets and scenes approved. Ready for Build.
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
                        <span className="ml-2 text-text-muted">{mediaLabel(kf.imageStatus)}</span>
                        {(kf.imageStatus?.detail || kf.imagePath) && <DetailsSection label="Keyframe details" className="mt-1">
                          <p className="break-words">{kf.imageStatus?.detail}</p>
                          <p className="break-all font-mono">{kf.imagePath}</p>
                        </DetailsSection>}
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
                value={preferredVideo}
                onChange={(e) => setPreferredVideo(e.target.value)}
              >
                <option value="">{routedVideo ? `Automatic — ${routedVideo.label}` : 'Automatic — no connected video model'}</option>
                {videoRoutes?.options.map((offering) => <option key={offering.id} value={offering.model}>{offering.label}</option>)}
                <option value="comfy:video_wan22_5b_ti2v">comfy:video_wan22_5b_ti2v</option>
                <option value="comfy:video_wan22_14b_i2v">comfy:video_wan22_14b_i2v</option>
                <option value="fal-ai/kling-v2-master">fal-ai/kling-v2-master</option>
                <option value="fal-ai/luma-ray-2">fal-ai/luma-ray-2</option>
              </select>
            </label>
            <Button
              variant="primary"
              disabled={!projectId || !breakdown || !videoModel || busy !== null}
              onClick={() => void handleCompilePreflight()}
            >
              {busy === 'preflight' ? 'Compiling…' : 'Compile Preflight'}
            </Button>
            <Button
              variant="default"
              disabled={!part7Unlocked || !breakdown || !videoModel || busy !== null}
              onClick={() => void handleSubmitCompiled()}
            >
              {busy === 'submit' ? 'Submitting…' : 'Submit Video Job'}
            </Button>
          </div>

          {!part7Unlocked && (
            <p className="text-xs text-warning">
              Approve the sheets, voice samples, and scene breakdown before building the video.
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
