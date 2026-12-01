import fs from 'node:fs';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import type {
  HardwareTier,
  HeadResult,
  ModelCatalog,
  ModelGroup,
  ModelProgress,
  ModelsSnapshot,
} from '../../shared/models';
import { parseModelCatalog } from './catalog';
import { checkUrl, downloadFile, makeProgress, mergeProgress, type DownloadHooks } from './downloader';
import { configureComfyUiPaths, modelTargetDir } from './comfy-paths';
import { pullOllamaModel, startOllama, type OllamaDeps } from './ollama';
import { ModelSettingsStore } from './settings';
import { extractArchive } from './extract';
import type { ProcessSupervisor } from '../process/supervisor';

export interface ModelManagerDeps {
  catalogPath: string;
  settings: ModelSettingsStore;
  modelsDir: string;
  hfToken(): string | undefined;
  reportPath: string;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  supervisor: ProcessSupervisor;
  spawnProcess: OllamaDeps['spawnProcess'];
  ollamaExecutable(): string | null;
  logDir?: string;
  hardwareTier: HardwareTier;
  ramGb: number | null;
  hooks: Pick<DownloadHooks, 'now' | 'sleep' | 'diskFree' | 'onProgress'>;
}

export class ModelManager {
  readonly catalog: ModelCatalog;
  readonly issues: string[];
  private readonly progress = new Map<string, ModelProgress>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly paused = new Set<string>();
  private readonly pauseWaiters = new Map<string, () => void>();
  private readonly listeners = new Set<(progress: ModelProgress[]) => void>();

  constructor(private readonly deps: ModelManagerDeps) {
    const raw = JSON.parse(fs.readFileSync(deps.catalogPath, 'utf8')) as unknown;
    const parsed = parseModelCatalog(raw);
    this.catalog = parsed.catalog;
    this.issues = parsed.issues;
  }

  snapshot(): ModelsSnapshot {
    const settings = this.deps.settings.get();
    return {
      catalog: this.catalog,
      progress: [...this.progress.values()],
      folders: settings.folders,
      comfyUiPath: settings.comfyUiPath,
      ollamaModelsPath: settings.ollamaModelsPath,
      hfTokenConfigured: settings.hfTokenConfigured,
      hardwareTier: this.deps.hardwareTier,
      issues: [...this.issues],
    };
  }

  onProgress(listener: (progress: ModelProgress[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snapshot = [...this.progress.values()];
    for (const listener of this.listeners) listener(snapshot);
  }

  setFolder(group: ModelGroup | 'all', folder: string): void {
    this.deps.settings.update({ folders: { ...this.deps.settings.get().folders, [group]: folder } });
  }

  setOllamaModelsPath(folder: string): void {
    this.deps.settings.update({ ollamaModelsPath: folder });
  }

  setComfyUiPath(folder: string): void {
    this.deps.settings.update({ comfyUiPath: folder });
  }

  setHfTokenConfigured(configured: boolean): void {
    this.deps.settings.update({ hfTokenConfigured: configured });
  }

  configurePaths() {
    const settings = this.deps.settings.get();
    return configureComfyUiPaths(settings.comfyUiPath, this.deps.modelsDir, this.catalog.baseUrls.comfyuiModelsSubfolders);
  }

  async check(url: string): Promise<HeadResult> {
    return checkUrl(url, this.deps.fetch, this.deps.hfToken());
  }

  startOllamaServer(): { ok: boolean; error?: string } {
    return startOllama(this.ollamaDeps(), this.deps.settings.get().ollamaModelsPath);
  }

  private ollamaDeps(): OllamaDeps {
    return {
      fetch: this.deps.fetch,
      supervisor: this.deps.supervisor,
      spawnProcess: this.deps.spawnProcess,
      executable: this.deps.ollamaExecutable,
      logDir: this.deps.logDir,
      now: this.deps.hooks.now,
    };
  }

  private targetDir(group: ModelGroup, file: { destSub?: string; extractTo?: string }): string {
    const settings = this.deps.settings.get();
    const root = settings.folders[group] ?? settings.folders.all ?? this.deps.modelsDir;
    return modelTargetDir(root, group, file);
  }

  async download(id: string): Promise<{ ok: boolean; error?: string }> {
    const item = this.catalog.items.find((entry) => entry.id === id);
    if (!item) return { ok: false, error: 'Unknown model.' };
    if (this.controllers.has(id)) return { ok: false, error: 'Already running.' };

    const controller = new AbortController();
    this.controllers.set(id, controller);
    this.paused.delete(id);
    const progress = makeProgress(id, item.files);
    this.progress.set(id, progress);
    this.emit();

    const pauseCheck = async (): Promise<void> => {
      while (this.paused.has(id) && !controller.signal.aborted) {
        await new Promise<void>((resolve) => this.pauseWaiters.set(id, resolve));
      }
    };
    const hooks: DownloadHooks = {
      fetch: this.deps.fetch,
      now: this.deps.hooks.now,
      sleep: this.deps.hooks.sleep,
      diskFree: this.deps.hooks.diskFree,
      onProgress: () => this.emit(),
    };

    try {
      if (item.installType === 'ollama_pull') {
        const settings = this.deps.settings.get();
        progress.status = 'downloading';
        this.emit();
        const result = await pullOllamaModel(this.ollamaDeps(), {
          tag: item.ollamaTag ?? item.id,
          modelsDir: settings.ollamaModelsPath,
          signal: controller.signal,
          onLine: (line) => {
            const file = progress.files[0];
            if (!file) return;
            file.status = 'downloading';
            file.bytes = line.completed ?? file.bytes;
            file.total = line.total ?? file.total;
            file.error = line.error;
            mergeProgress(progress);
            this.emit();
          },
        });
        if (!result.ok) {
          progress.status = 'failed';
          progress.error = result.error;
          this.emit();
          return result;
        }
        progress.status = 'installed';
        progress.files.forEach((file) => {
          file.status = 'installed';
          file.percent = 100;
        });
        mergeProgress(progress);
        this.emit();
        return { ok: true };
      }

      progress.status = 'checking';
      this.emit();
      for (const file of item.files) {
        if (controller.signal.aborted) throw new DOMException('Download canceled', 'AbortError');
        await pauseCheck();
        await downloadFile(file, {
          id,
          files: item.files,
          targetDir: (entry) => this.targetDir(item.group, entry),
          token: this.deps.hfToken(),
          signal: controller.signal,
          pause: pauseCheck,
          hooks,
        }, progress);
        if (file.extractTo && /\.(zip|7z)$/i.test(file.filename)) {
          progress.status = 'verifying';
          this.emit();
          const extracted = await extractArchive(
            path.join(this.targetDir(item.group, file), file.filename),
            this.targetDir(item.group, file),
            { supervisor: this.deps.supervisor, logDir: this.deps.logDir },
          );
          if (!extracted.ok) throw new Error(extracted.error ?? 'Extraction failed.');
        }
      }
      progress.status = 'installed';
      this.emit();
      return { ok: true };
    } catch (error) {
      if (controller.signal.aborted) {
        progress.status = 'canceled';
      } else {
        progress.status = 'failed';
        progress.error = error instanceof Error ? error.message : String(error);
      }
      this.emit();
      return { ok: false, error: progress.error };
    } finally {
      this.controllers.delete(id);
      this.paused.delete(id);
      this.pauseWaiters.get(id)?.();
      this.pauseWaiters.delete(id);
    }
  }

  pause(id: string): { ok: boolean } {
    if (!this.controllers.has(id)) return { ok: false };
    this.paused.add(id);
    const progress = this.progress.get(id);
    if (progress && progress.status === 'downloading') {
      progress.status = 'paused';
      this.emit();
    }
    return { ok: true };
  }

  resume(id: string): { ok: boolean } {
    if (!this.controllers.has(id) || !this.paused.has(id)) return { ok: false };
    this.paused.delete(id);
    const progress = this.progress.get(id);
    if (progress && progress.status === 'paused') {
      progress.status = 'downloading';
      this.emit();
    }
    this.pauseWaiters.get(id)?.();
    this.pauseWaiters.delete(id);
    return { ok: true };
  }

  cancel(id: string): { ok: boolean } {
    const controller = this.controllers.get(id);
    if (!controller) return { ok: false };
    controller.abort();
    this.paused.delete(id);
    this.pauseWaiters.get(id)?.();
    return { ok: true };
  }

  async reportBrokenLink(url: string): Promise<void> {
    await fsp.mkdir(path.dirname(this.deps.reportPath), { recursive: true });
    await fsp.appendFile(this.deps.reportPath, JSON.stringify({ at: this.deps.hooks.now(), url }) + '\n', 'utf8');
  }
}
