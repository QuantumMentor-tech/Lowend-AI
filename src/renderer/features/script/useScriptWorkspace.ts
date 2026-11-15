import { useCallback, useMemo, useState } from 'react';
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

export type WorkspaceView = 'create' | 'board';

export interface CreateForm {
  mode: Mode;
  preset: PresetId;
  title: string;
  thumbnail: string;
  script: string;
  topic: string;
}

export interface ScriptWorkspace {
  /** Stable id for this script draft, used as the cost-ledger project key. */
  projectId: string;
  form: CreateForm;
  project: Project;
  view: WorkspaceView;
  /** Scenes exist, so the storyboard tab is meaningful. */
  hasScenes: boolean;
  setView(view: WorkspaceView): void;
  patchForm(patch: Partial<CreateForm>): void;
  buildStoryboard(): void;
  setScenes(scenes: Scene[]): void;
  sendToScript(): void;
}

const EMPTY_PROJECT: Project = { title: '', thumbnail: '', cast: [], places: [], scenes: [] };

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
  const [projectId] = useState<string>(newProjectId);
  const [form, setForm] = useState<CreateForm>(INITIAL_FORM);
  const [project, setProject] = useState<Project>(EMPTY_PROJECT);
  const [view, setView] = useState<WorkspaceView>('create');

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

  const setScenes = useCallback((scenes: Scene[]) => {
    setProject((prev) => ({ ...prev, scenes }));
  }, []);

  const sendToScript = useCallback(() => {
    setForm((current) => ({ ...current, script: serializeScript(project) }));
  }, [project]);

  return useMemo(
    () => ({
      projectId,
      form,
      project,
      view,
      hasScenes: project.scenes.length > 0,
      setView,
      patchForm,
      buildStoryboard,
      setScenes,
      sendToScript,
    }),
    [projectId, form, project, view, patchForm, buildStoryboard, setScenes, sendToScript],
  );
}
