// Studio orchestration: folders, approvals, staleness, the continuity ledger
// and the regenerated master document. Reuses the same workspace snapshot that
// the existing Create/Voice/Look/Music/Build engines operate on.
import fs from 'node:fs';
import path from 'node:path';
import type {
  ContinuityContext,
  ContinuityIssue,
  StudioCreateInput,
  StudioLibraryEntry,
  StudioProgress,
  StudioProjectState,
  StudioProjectType,
  StudioSaveInput,
  StudioStage,
  StudioSummaryInput,
} from '../../shared/studio';
import { hashArtifact, hashForStage, staleStages, stageViews } from './stages';
import {
  chooseFolderName,
  masterDocPath,
  renamedFolderName,
  studioSubfolders,
  sanitizeFolderName,
} from './folders';
import { buildContinuityContext, checkContinuity } from './continuity';
import { masterDocBuffer } from './docx';
import { progressText } from './format';
import { StudioStore } from './store';

export interface StudioServiceOptions {
  store: StudioStore;
  /** Root that holds one folder per title (normally dataRoot/projects). */
  projectsRoot: string;
  /** OS user recorded on approvals. */
  user: string;
  log?(message: string): void;
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function scenesOf(snapshot: StudioProjectState['snapshot']): { idx: number }[] {
  const project = snapshot.project as { scenes?: unknown } | null | undefined;
  if (!Array.isArray(project?.scenes)) return [];
  return (project.scenes as Record<string, unknown>[]).map((scene, index) => ({
    idx: Number.isFinite(Number(scene.idx)) ? Number(scene.idx) : index,
  }));
}

export class StudioService {
  private readonly store: StudioStore;
  private readonly root: string;

  constructor(private readonly options: StudioServiceOptions) {
    this.store = options.store;
    this.root = path.resolve(options.projectsRoot);
  }

  private ensureRoot(): void {
    fs.mkdirSync(this.root, { recursive: true });
  }

  private takenNames(): string[] {
    let onDisk: string[] = [];
    try {
      onDisk = fs.readdirSync(this.root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch {
      onDisk = [];
    }
    return [...this.store.folderNames(this.root), ...onDisk];
  }

  private createFolder(title: string): { root: string; folderName: string; folderPath: string } {
    this.ensureRoot();
    const folderName = chooseFolderName(title, this.takenNames());
    const folderPath = path.join(this.root, folderName);
    fs.mkdirSync(folderPath, { recursive: true });
    for (const relative of studioSubfolders()) {
      fs.mkdirSync(path.join(folderPath, relative), { recursive: true });
    }
    return { root: this.root, folderName, folderPath };
  }

  create(input: StudioCreateInput): StudioProjectState {
    const title = String(input.title ?? '').trim() || 'Untitled title';
    const projectId = createId('studio');
    const folder = this.createFolder(title);
    const created = this.store.create({
      projectId,
      title,
      type: input.type as StudioProjectType,
      format: input.format,
      snapshot: input.snapshot,
      folder,
    });
    void this.regenerateDoc(projectId);
    return this.decorate(created);
  }

  state(projectId: string): StudioProjectState | null {
    const state = this.store.get(projectId);
    if (!state) return null;
    this.refreshStaleness(state);
    const next = this.store.get(projectId);
    return next ? this.decorate(next) : null;
  }

  list(): StudioLibraryEntry[] {
    return this.store.list();
  }

  save(input: StudioSaveInput): StudioProjectState {
    const state = this.store.get(input.projectId);
    if (!state) throw new Error('Title not found.');
    this.store.saveSnapshot(input.projectId, input.snapshot, input.stage, input.progress);
    const updated = this.store.get(input.projectId);
    if (updated) this.refreshStaleness(updated);
    const next = this.store.get(input.projectId);
    if (!next) throw new Error('Title not found.');
    return this.decorate(next);
  }

  setPosition(
    projectId: string,
    position: Partial<Pick<StudioProgress, 'currentSeason' | 'currentEpisode' | 'currentPart' | 'completedSeasons' | 'completedEpisodes' | 'completedParts' | 'stage'>>,
  ): StudioProjectState {
    this.store.setPosition(projectId, position);
    const next = this.state(projectId);
    if (!next) throw new Error('Title not found.');
    return next;
  }

  approve(projectId: string, stage: StudioStage): StudioProjectState {
    const state = this.store.get(projectId);
    if (!state) throw new Error('Title not found.');
    const hash = hashForStage(state.snapshot, stage);
    this.store.addApproval(projectId, stage, hash, this.options.user);
    this.store.setPosition(projectId, { stage });
    this.refreshStaleness(state);
    void this.regenerateDoc(projectId).catch((error) => {
      this.options.log?.('master document: ' + (error instanceof Error ? error.message : String(error)));
    });
    const next = this.store.get(projectId);
    if (!next) throw new Error('Title not found.');
    return this.decorate(next);
  }

  rename(projectId: string, title: string): StudioProjectState {
    const state = this.store.get(projectId);
    if (!state) throw new Error('Title not found.');
    const clean = String(title ?? '').trim() || 'Untitled title';
    if (state.folder) {
      const desired = renamedFolderName(state.folder.folderName, clean, this.takenNames());
      if (desired.toLowerCase() !== state.folder.folderName.toLowerCase()) {
        const target = path.join(this.root, desired);
        fs.renameSync(state.folder.folderPath, target);
        this.store.setFolder(projectId, { root: this.root, folderName: desired, folderPath: target });
      }
    } else {
      const folder = this.createFolder(clean);
      this.store.setFolder(projectId, folder);
    }
    this.store.rename(projectId, clean);
    void this.regenerateDoc(projectId).catch(() => undefined);
    const next = this.store.get(projectId);
    if (!next) throw new Error('Title not found.');
    return this.decorate(next);
  }

  async regenerateDoc(projectId: string): Promise<{ ok: boolean; path?: string; error?: string }> {
    const state = this.store.get(projectId);
    if (!state) return { ok: false, error: 'Title not found.' };
    if (!state.folder) return { ok: false, error: 'This title has no folder yet.' };
    try {
      const buffer = await masterDocBuffer({
        projectId,
        title: state.title,
        type: state.type,
        format: state.format,
        progressText: this.progressText(state),
        snapshot: state.snapshot,
        approvals: state.approvals,
        bible: state.bible,
        summaries: state.summaries,
      });
      const target = masterDocPath(state.folder.folderPath, state.title);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, target);
      return { ok: true, path: target };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  continuitySaveBible(projectId: string, text: string): StudioProjectState {
    const clean = String(text ?? '');
    this.store.saveBible(projectId, clean, false, hashArtifact(clean));
    const next = this.state(projectId);
    if (!next) throw new Error('Title not found.');
    return next;
  }

  continuityApproveBible(projectId: string): StudioProjectState {
    const state = this.store.get(projectId);
    if (!state) throw new Error('Title not found.');
    this.store.saveBible(projectId, state.bible.text, true, hashArtifact(state.bible.text));
    const next = this.state(projectId);
    if (!next) throw new Error('Title not found.');
    return next;
  }

  continuitySaveSummary(projectId: string, input: StudioSummaryInput): StudioProjectState {
    const state = this.store.get(projectId);
    if (!state) throw new Error('Title not found.');
    this.store.saveSummary(
      projectId,
      {
        id: `${projectId}:${input.season}:${input.episode}`,
        season: Number(input.season) || 1,
        episode: Number(input.episode) || 1,
        events: input.events.map(String).filter(Boolean),
        characterStates: input.characterStates.map((entry) => ({
          character: String(entry.character ?? ''),
          state: String(entry.state ?? ''),
        })),
        relationshipChanges: input.relationshipChanges.map((entry) => ({
          pair: String(entry.pair ?? ''),
          change: String(entry.change ?? ''),
        })),
        openThreads: input.openThreads.map(String).filter(Boolean),
        sceneCitations: input.sceneCitations.map(Number).filter((value) => Number.isFinite(value)),
      },
      false,
    );
    const next = this.state(projectId);
    if (!next) throw new Error('Title not found.');
    return next;
  }

  continuityApproveSummary(projectId: string, summaryId: string): StudioProjectState {
    this.store.approveSummary(projectId, summaryId);
    const next = this.state(projectId);
    if (!next) throw new Error('Title not found.');
    return next;
  }

  continuityCheck(projectId: string): ContinuityIssue[] {
    const state = this.store.get(projectId);
    if (!state) return [];
    const sceneIdxs = scenesOf(state.snapshot).map((scene) => scene.idx);
    return checkContinuity({ summaries: state.summaries, sceneIdxs, onlyApproved: true });
  }

  continuityContext(projectId: string, budgetTokens: number, query?: string): ContinuityContext {
    const state = this.store.get(projectId);
    if (!state) {
      return { text: '', tokens: 0, summaryIds: [], bibleIncluded: false, truncated: false };
    }
    return buildContinuityContext({
      bible: state.bible,
      summaries: state.summaries,
      budgetTokens,
      query,
    });
  }

  private progressText(state: StudioProjectState): string {
    return progressText(state.type, state.format, state.progress);
  }

  private refreshStaleness(state: StudioProjectState): void {
    const stale = staleStages(state.snapshot, state.approvals);
    if (stale.length) this.store.markStale(state.projectId, stale);
  }

  private decorate(state: StudioProjectState): StudioProjectState {
    return {
      ...state,
      stages: stageViews(state.snapshot, state.approvals),
      folder: state.folder
        ? {
            ...state.folder,
            folderName: state.folder.folderName || sanitizeFolderName(state.title),
          }
        : null,
    };
  }
}
