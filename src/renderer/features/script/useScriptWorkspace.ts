import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MODES,
  PRESETS,
  parseScript,
  serializeScript,
  type Mode,
  type PresetId,
  type Project,
  type Scene,
} from '../../../core/script';
import type { LookSettings } from '../../../shared/look';
import { DEFAULT_LOOK } from '../../../shared/look';
import type { StudioProjectType, StudioSnapshot } from '../../../shared/studio';
import type { ScriptWriterBrief } from '../../../shared/providers';
import type { RhymeLinesPerPicture, RhymeSettings } from '../../../shared/formats';
import { getApi } from '../../lib/bridge';

export type WorkspaceView = 'create' | 'voice' | 'cast' | 'places' | 'board' | 'look' | 'music' | 'build';

export interface CreateForm {
  mode: Mode;
  preset: PresetId;
  title: string;
  thumbnail: string;
  script: string;
  topic: string;
  writerBrief?: ScriptWriterBrief;
}

export interface StudioHydration {
  projectId: string;
  studioId: string;
  type: StudioProjectType;
  form?: Partial<CreateForm>;
  project: Project;
  look?: LookSettings | null;
  myStyleId?: string | null;
  lyrics?: string;
  linesPerPicture?: RhymeLinesPerPicture;
  rhymeSettings?: RhymeSettings | null;
  view?: WorkspaceView;
  focusScene?: number | null;
}

export interface ScriptWorkspace {
  /** Stable id for this script draft, used as the cost-ledger project key. */
  projectId: string;
  /** Set when this draft belongs to a persisted Studio title. */
  studioId: string | null;
  studioType: StudioProjectType | null;
  form: CreateForm;
  project: Project;
  view: WorkspaceView;
  /** Scene to select when the storyboard opens (e.g. from a Build square). */
  focusScene: number | null;
  /** Look tab state for this draft; also sent with the build. */
  look: LookSettings;
  /** Saved "My style" applied on top of the look, if any. */
  myStyleId: string | null;
  /** Scenes exist, so the storyboard tab is meaningful. */
  hasScenes: boolean;
  /** Lyrics for a kids rhyme (the Create tab swaps the script box for them). */
  lyrics: string;
  linesPerPicture: RhymeLinesPerPicture;
  rhymeSettings: RhymeSettings;
  setView(view: WorkspaceView): void;
  setFocusScene(idx: number | null): void;
  patchForm(patch: Partial<CreateForm>): void;
  setLook(look: LookSettings): void;
  setMyStyle(id: string | null): void;
  setLyrics(lyrics: string): void;
  setLinesPerPicture(value: RhymeLinesPerPicture): void;
  setRhymeSettings(settings: RhymeSettings): void;
  buildStoryboard(): void;
  /** Build the storyboard from a script the caller already has (a rhyme plan). */
  loadScenes(scenes: Scene[], title?: string): void;
  setScenes(scenes: Scene[]): void;
  sendToScript(): void;
  /** Load a persisted title exactly where it stopped. */
  hydrateStudio(input: StudioHydration): void;
  /** Start a fresh title that is already persisted by the Studio service. */
  startStudio(projectId: string, type: StudioProjectType): void;
  /** Everything Main needs to persist/approve this workspace. */
  snapshotForStudio(): StudioSnapshot;
}

const EMPTY_PROJECT: Project = { title: '', thumbnail: '', cast: [], places: [], scenes: [] };

const DEFAULT_RHYME_SETTINGS: RhymeSettings = {
  lyrics: '',
  lyricsSource: 'paste',
  musicStyle: 'kids',
  customStyle: '',
  singer: null,
  linesPerPicture: 2,
  karaoke: true,
};

function newProjectId(): string {
  const cryptoApi = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const INITIAL_FORM: CreateForm = {
  mode: MODES[0] ?? 'single',
  preset: PRESETS[1]?.id ?? 'story',
  title: '',
  thumbnail: '',
  script: '',
  topic: '',
};

/**
 * Holds the script workspace state above the page switch, so moving to
 * Settings and back never loses a half-written script or a built storyboard.
 */
export function useScriptWorkspace(): ScriptWorkspace {
  const [projectId, setProjectId] = useState<string>(newProjectId);
  const [studioId, setStudioId] = useState<string | null>(null);
  const [studioType, setStudioType] = useState<StudioProjectType | null>(null);
  const [form, setForm] = useState<CreateForm>(INITIAL_FORM);
  const [project, setProject] = useState<Project>(EMPTY_PROJECT);
  const [view, setView] = useState<WorkspaceView>('create');
  const [focusScene, setFocusScene] = useState<number | null>(null);
  const [look, setLook] = useState<LookSettings>(DEFAULT_LOOK);
  const [myStyleId, setMyStyle] = useState<string | null>(null);
  const [lyrics, setLyricsState] = useState('');
  const [linesPerPicture, setLinesPerPictureState] = useState<RhymeLinesPerPicture>(2);
  const [rhymeSettings, setRhymeSettings] = useState<RhymeSettings>(DEFAULT_RHYME_SETTINGS);

  // Start from the look saved in settings, so the tab is not reset every launch.
  useEffect(() => {
    let mounted = true;
    getApi()
      .look.snapshot()
      .then((snapshot) => {
        if (mounted && snapshot.current) setLook(snapshot.current);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const patchForm = useCallback((patch: Partial<CreateForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  }, []);

  const buildStoryboard = useCallback(() => {
    const parsed = parseScript(form.script);
    setProject({
      title: form.title.trim() || parsed.title,
      thumbnail: form.thumbnail.trim() || parsed.thumbnail,
      cast: parsed.cast,
      places: parsed.places,
      scenes: parsed.scenes,
    });
    setView('board');
  }, [form]);

  const loadScenes = useCallback((scenes: Scene[], title?: string) => {
    setProject((prev) => ({ ...prev, title: title?.trim() || prev.title, scenes }));
    setView('board');
  }, []);

  const setScenes = useCallback((scenes: Scene[]) => {
    setProject((prev) => ({ ...prev, scenes }));
  }, []);

  const hydrateStudio = useCallback((input: StudioHydration) => {
    setProjectId(input.projectId);
    setStudioId(input.studioId);
    setStudioType(input.type);
    setForm({ ...INITIAL_FORM, ...(input.form ?? {}) });
    setProject(input.project);
    if (input.look) setLook(input.look);
    setMyStyle(input.myStyleId ?? null);
    setLyricsState(input.lyrics ?? '');
    setLinesPerPictureState(input.linesPerPicture ?? 2);
    if (input.rhymeSettings) setRhymeSettings(input.rhymeSettings);
    setFocusScene(input.focusScene ?? null);
    setView(input.view ?? 'create');
  }, []);

  const startStudio = useCallback((id: string, type: StudioProjectType) => {
    setProjectId(id);
    setStudioId(id);
    setStudioType(type);
    setForm({ ...INITIAL_FORM });
    setProject(EMPTY_PROJECT);
    setFocusScene(null);
    setView('create');
  }, []);

  const snapshotForStudio = useCallback((): StudioSnapshot => ({
    form: { ...form } as Record<string, unknown>,
    project,
    look,
    myStyleId,
    lyrics,
    linesPerPicture,
    rhymeSettings,
    view,
    focusScene,
  }), [form, project, look, myStyleId, lyrics, linesPerPicture, rhymeSettings, view, focusScene]);

  const setLyrics = useCallback((value: string) => {
    setLyricsState(value);
    setRhymeSettings((prev) => ({ ...prev, lyrics: value }));
  }, []);

  const setLinesPerPicture = useCallback((value: RhymeLinesPerPicture) => {
    setLinesPerPictureState(value);
    setRhymeSettings((prev) => ({ ...prev, linesPerPicture: value }));
  }, []);

  const sendToScript = useCallback(() => {
    setForm((current) => ({ ...current, script: serializeScript(project) }));
  }, [project]);

  return useMemo(
    () => ({
      projectId,
      studioId,
      studioType,
      form,
      project,
      view,
      focusScene,
      look,
      myStyleId,
      hasScenes: project.scenes.length > 0,
      lyrics,
      linesPerPicture,
      rhymeSettings,
      setView,
      setFocusScene,
      patchForm,
      setLook,
      setMyStyle,
      setLyrics,
      setLinesPerPicture,
      setRhymeSettings,
      buildStoryboard,
      loadScenes,
      setScenes,
      sendToScript,
      hydrateStudio,
      startStudio,
      snapshotForStudio,
    }),
    [
      projectId,
      studioId,
      studioType,
      form,
      project,
      view,
      focusScene,
      look,
      myStyleId,
      lyrics,
      linesPerPicture,
      rhymeSettings,
      patchForm,
      setLyrics,
      setLinesPerPicture,
      buildStoryboard,
      loadScenes,
      setScenes,
      sendToScript,
      hydrateStudio,
      startStudio,
      snapshotForStudio,
    ],
  );
}
