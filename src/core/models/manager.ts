import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import type {
  HardwareTier,
  HeadResult,
  MissingModelFile,
  ModelCatalog,
  ModelCheckResult,
  ModelGroup,
  ModelItem,
  ModelProgress,
  ModelsSnapshot,
} from '../../shared/models';
import { parseModelCatalog, tierSupported } from './catalog';
import { checkUrl, downloadFile, makeProgress, mergeProgress, type DownloadHooks } from './downloader';
import { configureComfyUiPaths, modelTargetDir } from './comfy-paths';
import { pullOllamaModel, startOllama, type OllamaDeps } from './ollama';
import { ModelSettingsStore } from './settings';
import { extractArchive } from './extract';
import { ModelQueueStore, type ModelQueueEntry } from './queue';
import type { SetupPlan } from '../../shared/setup';
import type { Db } from '../db/sqlite';
import type { ProcessSupervisor } from '../process/supervisor';
import type { PythonInstaller } from '../python/installer';

export interface ModelManagerDeps {
  db: Db;
  catalogPath: string;
  catalogCachePath: string;
  catalogUrl?: string | null;
  settings: ModelSettingsStore;
  modelsDir: string;
  hfToken(): string | undefined;
  reportPath: string;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  supervisor: ProcessSupervisor;
  spawnProcess: OllamaDeps['spawnProcess'];
  ollamaExecutable(): string | null;
  pythonInstaller: PythonInstaller;
  sevenZipPath?: string;
  logDir?: string;
  hardwareTier: HardwareTier;
  ramGb: number | null;
  hooks: Pick<DownloadHooks, 'now' | 'sleep' | 'diskFree' | 'onProgress'>;
}

function matchesHash(file: string, expected: string): Promise<boolean> {
  return new Promise((resolve) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', () => resolve(false));
    stream.on('end', () => resolve(hash.digest('hex') === expected.toLowerCase()));
  });
}

function parseSize(value: string | null | undefined): number {
  if (!value) return 0;
  const match = /([\d.]+)\s*(B|KB|MB|GB|TB)/i.exec(value);
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = match[2].toUpperCase();
  const factor = unit === 'TB' ? 1024 ** 4 : unit === 'GB' ? 1024 ** 3 : unit === 'MB' ? 1024 ** 2 : unit === 'KB' ? 1024 : 1;
  return Math.round(amount * factor);
}

const GROUP_ORDER: ModelGroup[] = [
  'core',
  'captions',
  'voice',
  'ai_text',
  'image_video_engine',
  'images',
  'video',
  'music',
];

export class ModelManager {
  catalog: ModelCatalog;
  issues: string[];
  private readonly progress = new Map<string, ModelProgress>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly listeners = new Set<(progress: ModelProgress[]) => void>();
  private readonly catalogListeners = new Set<(snapshot: ModelsSnapshot) => void>();
  private readonly queue: ModelQueueStore;
  private active: { id: string; controller: AbortController } | null = null;
  private pumping = false;

  constructor(private readonly deps: ModelManagerDeps) {
    const bundled = parseModelCatalog(JSON.parse(fs.readFileSync(deps.catalogPath, 'utf8')) as unknown);
    const cached = this.loadCachedCatalog();
    const initial = cached && cached.catalog.version >= bundled.catalog.version ? cached : bundled;
    this.catalog = initial.catalog;
    this.issues = [...initial.issues];
    this.queue = new ModelQueueStore(deps.db);
    this.hydrateQueue();
  }

  private loadCachedCatalog(): ReturnType<typeof parseModelCatalog> | null {
    if (!fs.existsSync(this.deps.catalogCachePath)) return null;
    try {
      const parsed = parseModelCatalog(JSON.parse(fs.readFileSync(this.deps.catalogCachePath, 'utf8')) as unknown);
      return parsed.catalog.items.length > 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Fetch an optional newer catalog. Bad JSON/network never breaks the bundled catalog. */
  async refreshRemoteCatalog(): Promise<{ updated: boolean; error?: string }> {
    const url = (this.deps.catalogUrl || this.deps.settings.get().catalogUrl || '').trim();
    if (!url) return { updated: false };
    if (!/^https:\/\//i.test(url)) return { updated: false, error: 'Catalog URL must use HTTPS.' };
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
        return { updated: false, error: 'Catalog URL must be a clean HTTPS URL.' };
      }
      const response = await this.deps.fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) return { updated: false, error: `Catalog server returned HTTP ${response.status}.` };
      const parsed = parseModelCatalog(await response.json());
      if (parsed.catalog.items.length === 0) return { updated: false, error: 'Remote catalog has no usable models.' };
      if (parsed.catalog.version <= this.catalog.version) return { updated: false };
      this.catalog = parsed.catalog;
      this.issues = [...parsed.issues];
      fs.mkdirSync(path.dirname(this.deps.catalogCachePath), { recursive: true });
      fs.writeFileSync(this.deps.catalogCachePath, JSON.stringify(parsed.catalog, null, 2), 'utf8');
      this.emitCatalog();
      return { updated: true };
    } catch (error) {
      return { updated: false, error: error instanceof Error ? error.message : String(error) };
    }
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
      python: this.deps.pythonInstaller.status(this.pythonSpecs()),
      installed: this.installedIds(),
      pythonPending: settings.pythonPending,
    };
  }

  private pythonSpecs() {
    return this.catalog.items
      .map((item) => item.python)
      .filter((spec): spec is NonNullable<typeof spec> => Boolean(spec));
  }

  onProgress(listener: (progress: ModelProgress[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onCatalogChanged(listener: (snapshot: ModelsSnapshot) => void): () => void {
    this.catalogListeners.add(listener);
    return () => this.catalogListeners.delete(listener);
  }

  private emit(): void {
    const snapshot = [...this.progress.values()];
    for (const listener of this.listeners) listener(snapshot);
  }

  private emitCatalog(): void {
    const snapshot = this.snapshot();
    for (const listener of this.catalogListeners) listener(snapshot);
  }

  item(id: string): ModelItem | undefined {
    return this.catalog.items.find((entry) => entry.id === id);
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

  setHardwareTier(tier: HardwareTier, ramGb: number | null): void {
    this.deps.hardwareTier = tier;
    this.deps.ramGb = ramGb;
    this.emitCatalog();
  }

  planForTier(tier: HardwareTier, ramGb: number | null): SetupPlan {
    const items = this.sortByDependencies(
      this.catalog.items.filter(
        (item) =>
          item.installType !== 'files_plus_python_package' &&
          tierSupported(item.tier, tier, ramGb) &&
          !this.installedIds().includes(item.id),
      ),
    ).map((item) => ({
      id: item.id,
      name: item.name,
      group: item.group,
      tier: item.tier,
      sizeApprox: item.sizeApprox ?? null,
      bytes: parseSize(item.sizeApprox),
    }));
    const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0);
    const minutes = totalBytes > 0 ? Math.max(1, Math.ceil(totalBytes / (20 * 1024 * 1024) / 60)) : 0;
    return { items, totalBytes, minutes };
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

  folderFor(id: string): string | null {
    const item = this.item(id);
    if (!item) return null;
    const queueFolder = this.queue.get(id)?.folder;
    if (queueFolder) return queueFolder;
    return this.modelRoot(item);
  }

  private modelRoot(item: ModelItem): string {
    const settings = this.deps.settings.get();
    return settings.folders[item.group] ?? settings.folders.all ?? this.deps.modelsDir;
  }

  private targetDir(item: ModelItem, file: { destSub?: string; extractTo?: string }, root?: string): string {
    return modelTargetDir(root ?? this.modelRoot(item), item.group, file);
  }

  private filePath(item: ModelItem, file: { filename: string; destSub?: string; extractTo?: string }, root?: string): string {
    return path.join(this.targetDir(item, file, root), file.filename);
  }

  private installedIds(): string[] {
    const ids: string[] = [];
    for (const item of this.catalog.items) {
      if (item.installType === 'ollama_pull') {
        if (this.queue.get(item.id)?.status === 'installed') ids.push(item.id);
        continue;
      }
      if (item.files.length === 0) continue;
      const folder = this.folderFor(item.id) ?? this.modelRoot(item);
      if (item.files.every((file) => fs.existsSync(this.filePath(item, file, folder)))) ids.push(item.id);
    }
    return ids;
  }

  private hydrateQueue(): void {
    for (const entry of this.queue.list()) {
      if (entry.status === 'canceled') continue;
      const item = this.item(entry.itemId);
      if (!item) continue;
      const progress = makeProgress(item.id, item.files);
      progress.status =
        entry.status === 'installed'
          ? 'installed'
          : entry.status === 'failed'
            ? 'failed'
            : entry.status === 'paused'
              ? 'paused'
              : entry.status === 'verifying'
                ? 'verifying'
                : entry.status === 'downloading'
                  ? 'downloading'
                  : 'queued';
      progress.error = entry.error;
      if (progress.status === 'installed') {
        progress.files.forEach((file) => {
          file.status = 'installed';
          file.percent = 100;
        });
      }
      this.progress.set(item.id, mergeProgress(progress));
    }
  }

  /** Recover persisted queue and begin draining it. */
  start(): void {
    this.queue.recover();
    this.hydrateQueue();
    this.emit();
    void this.pump();
  }

  async download(id: string): Promise<{ ok: boolean; error?: string }> {
    const item = this.item(id);
    if (!item) return { ok: false, error: 'Unknown model.' };
    const existing = this.queue.get(id);
    if (existing && ['queued', 'downloading', 'paused', 'verifying'].includes(existing.status)) {
      return { ok: false, error: 'Already queued.' };
    }
    this.queue.enqueue(id, this.modelRoot(item));
    const progress = makeProgress(item.id, item.files);
    progress.status = 'queued';
    this.progress.set(item.id, progress);
    this.emit();
    void this.pump();
    return { ok: true };
  }

  async downloadGroup(group: ModelGroup): Promise<{ ok: boolean; queued: string[]; error?: string }> {
    const queued: string[] = [];
    for (const item of this.catalog.items.filter((entry) => entry.group === group)) {
      if (this.installedIds().includes(item.id)) continue;
      const existing = this.queue.get(item.id);
      if (existing && ['queued', 'downloading', 'paused', 'verifying'].includes(existing.status)) continue;
      this.queue.enqueue(item.id, this.modelRoot(item));
      const progress = makeProgress(item.id, item.files);
      progress.status = 'queued';
      this.progress.set(item.id, progress);
      queued.push(item.id);
    }
    this.emit();
    void this.pump();
    return { ok: true, queued };
  }

  async downloadRecommended(): Promise<{ ok: boolean; queued: string[]; error?: string }> {
    const candidates = this.catalog.items.filter(
      (item) =>
        item.installType !== 'files_plus_python_package' &&
        tierSupported(item.tier, this.deps.hardwareTier, this.deps.ramGb) &&
        !this.installedIds().includes(item.id),
    );
    const sorted = this.sortByDependencies(candidates);
    const queued: string[] = [];
    for (const item of sorted) {
      const existing = this.queue.get(item.id);
      if (existing && ['queued', 'downloading', 'paused', 'verifying'].includes(existing.status)) continue;
      this.queue.enqueue(item.id, this.modelRoot(item));
      const progress = makeProgress(item.id, item.files);
      progress.status = 'queued';
      this.progress.set(item.id, progress);
      queued.push(item.id);
    }
    this.emit();
    void this.pump();
    return { ok: true, queued };
  }

  private sortByDependencies(items: ModelItem[]): ModelItem[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    const visited = new Set<string>();
    const result: ModelItem[] = [];
    const visit = (item: ModelItem) => {
      if (visited.has(item.id)) return;
      visited.add(item.id);
      for (const dependency of item.requires ?? []) {
        const dep = byId.get(dependency);
        if (dep) visit(dep);
      }
      result.push(item);
    };
    for (const item of [...items].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))) {
      visit(item);
    }
    return result;
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.active) {
        const entry = this.queue.next();
        if (!entry) break;
        const item = this.item(entry.itemId);
        if (!item) {
          this.queue.setStatus(entry.itemId, 'failed', 'Unknown model.');
          continue;
        }
        await this.runItem(item, entry);
      }
    } finally {
      this.pumping = false;
    }
  }

  private async runItem(item: ModelItem, entry: ModelQueueEntry): Promise<void> {
    const controller = new AbortController();
    this.active = { id: item.id, controller };
    this.controllers.set(item.id, controller);
    const progress = this.progress.get(item.id) ?? makeProgress(item.id, item.files);
    this.progress.set(item.id, progress);
    this.queue.setStatus(item.id, 'downloading');
    progress.status = 'downloading';
    progress.error = undefined;
    this.emit();

    const hooks: DownloadHooks = {
      fetch: this.deps.fetch,
      now: this.deps.hooks.now,
      sleep: this.deps.hooks.sleep,
      diskFree: this.deps.hooks.diskFree,
      onProgress: () => {
        mergeProgress(progress);
        this.emit();
      },
    };
    const root = entry.folder || this.modelRoot(item);

    try {
      if (item.installType === 'ollama_pull') {
        const settings = this.deps.settings.get();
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
        if (!result.ok) throw new Error(result.error ?? 'Ollama pull failed.');
      } else {
        progress.status = 'checking';
        this.emit();
        for (const file of item.files) {
          if (controller.signal.aborted) throw new DOMException('Download canceled', 'AbortError');
          await downloadFile(
            file,
            {
              id: item.id,
              files: item.files,
              targetDir: () => this.targetDir(item, file, root),
              token: this.deps.hfToken(),
              signal: controller.signal,
              hooks,
            },
            progress,
          );
          if (file.extractTo && /\.(zip|7z)$/i.test(file.filename)) {
            progress.status = 'verifying';
            progress.stage = 'Extracting';
            this.emit();
            const extracted = await extractArchive(
              this.filePath(item, file, root),
              this.targetDir(item, file, root),
              {
                supervisor: this.deps.supervisor,
                logDir: this.deps.logDir,
                sevenZipPath: this.deps.sevenZipPath,
              },
            );
            if (!extracted.ok) throw new Error(extracted.error ?? 'Extraction failed.');
          }
          if (item.installType === 'exe_installer' && file === item.files[0]) {
            progress.status = 'verifying';
            progress.stage = 'Running the official installer';
            this.emit();
            await this.runInstaller(this.filePath(item, file, root));
          }
        }
        if (item.installType === 'files_plus_python_package' && item.python) {
          const settings = this.deps.settings.get();
          const pending = [...new Set([...settings.pythonPending, item.python.engine])];
          this.deps.settings.update({ pythonPending: pending });
          progress.stage = 'Python add-on recorded (install it later)';
        }
      }
      progress.status = 'installed';
      progress.stage = progress.stage ?? 'Ready';
      progress.files.forEach((file) => {
        file.status = 'installed';
        file.percent = 100;
      });
      mergeProgress(progress);
      this.queue.setStatus(item.id, 'installed');
      this.emit();
    } catch (error) {
      const status = this.queue.get(item.id)?.status;
      if (status === 'paused') {
        progress.status = 'paused';
      } else if (status === 'canceled' || controller.signal.aborted) {
        progress.status = 'canceled';
      } else {
        progress.status = 'failed';
        progress.error = error instanceof Error ? error.message : String(error);
        this.queue.setStatus(item.id, 'failed', progress.error);
      }
      this.emit();
    } finally {
      this.controllers.delete(item.id);
      this.active = null;
    }
  }

  private runInstaller(file: string): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const handle = this.deps.supervisor.start({
          id: `installer-${Date.now().toString(36)}`,
          kind: 'other',
          label: 'Official installer',
          transient: true,
          command: file,
          args: [],
          cwd: path.dirname(file),
          logName: 'installer',
          logDir: this.deps.logDir,
          restart: { enabled: false },
          onChild: (child) => {
            child.once('error', (error) => {
              if (settled) return;
              settled = true;
              reject(error);
            });
            child.once('close', (code) => {
              if (settled) return;
              settled = true;
              if (code === 0) resolve();
              else reject(new Error(`The installer exited with code ${code ?? 'unknown'}.`));
            });
          },
        });
        if (!handle.status().running) {
          throw new Error(handle.status().lastError ?? 'The installer did not start.');
        }
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  pause(id: string): { ok: boolean } {
    const entry = this.queue.get(id);
    if (!entry || !['queued', 'downloading', 'verifying'].includes(entry.status)) return { ok: false };
    this.queue.setStatus(id, 'paused');
    if (this.active?.id === id) this.active.controller.abort();
    const progress = this.progress.get(id);
    if (progress) {
      progress.status = 'paused';
      this.emit();
    }
    return { ok: true };
  }

  resume(id: string): { ok: boolean } {
    const entry = this.queue.get(id);
    if (!entry || entry.status !== 'paused') return { ok: false };
    this.queue.setStatus(id, 'queued');
    const progress = this.progress.get(id);
    if (progress) {
      progress.status = 'queued';
      progress.error = undefined;
      this.emit();
    }
    void this.pump();
    return { ok: true };
  }

  cancel(id: string): { ok: boolean } {
    const entry = this.queue.get(id);
    if (!entry) return { ok: false };
    this.queue.setStatus(id, 'canceled');
    if (this.active?.id === id) this.active.controller.abort();
    const progress = this.progress.get(id);
    if (progress) {
      progress.status = 'canceled';
      this.emit();
    }
    return { ok: true };
  }

  async remove(id: string): Promise<{ ok: boolean; error?: string }> {
    if (this.active?.id === id) return { ok: false, error: 'Cancel the download before removing it.' };
    const item = this.item(id);
    if (!item) return { ok: false, error: 'Unknown model.' };
    if (item.installType === 'ollama_pull') {
      this.queue.remove(id);
      this.progress.delete(id);
      this.emit();
      return { ok: true };
    }
    const shared = new Set(
      this.catalog.items
        .filter((entry) => entry.id !== id)
        .flatMap((entry) => entry.files.filter((file) => file.shared).map((file) => file.filename)),
    );
    for (const file of item.files) {
      if (shared.has(file.filename)) continue;
      const finalPath = this.filePath(item, file);
      fs.rmSync(finalPath, { force: true });
      fs.rmSync(`${finalPath}.part`, { force: true });
    }
    this.queue.remove(id);
    this.progress.delete(id);
    this.emitCatalog();
    this.emit();
    return { ok: true };
  }

  async checkModels(): Promise<ModelCheckResult> {
    const missing: MissingModelFile[] = [];
    let checked = 0;
    for (const item of this.catalog.items) {
      if (item.installType === 'ollama_pull' || item.files.length === 0) continue;
      checked += 1;
      const files = item.files
        .filter((file) => !fs.existsSync(this.filePath(item, file)))
        .map((file) => file.filename);
      if (files.length) missing.push({ itemId: item.id, itemName: item.name, files });
    }
    return { ok: missing.length === 0, checked, missing };
  }

  async doctorAll(): Promise<import('../../shared/models').ModelDoctorResult> {
    const issues: import('../../shared/models').ModelDoctorIssue[] = [];
    let checked = 0;
    for (const item of this.catalog.items) {
      if (item.installType === 'ollama_pull' || item.files.length === 0) continue;
      const present = item.files.filter((file) => fs.existsSync(this.filePath(item, file)));
      if (present.length === 0 && this.queue.get(item.id)?.status !== 'installed') continue;
      checked += 1;
      const bad: string[] = [];
      for (const file of item.files) {
        const finalPath = this.filePath(item, file);
        if (!fs.existsSync(finalPath)) {
          bad.push(file.filename);
          continue;
        }
        if (file.sha256 && !(await matchesHash(finalPath, file.sha256))) {
          const quarantine = `${finalPath}.quarantine-${Date.now()}`;
          fs.renameSync(finalPath, quarantine);
          bad.push(file.filename);
        }
      }
      if (bad.length) issues.push({ itemId: item.id, itemName: item.name, files: bad });
    }
    return { ok: issues.length === 0, checked, issues };
  }

  async repairPython(engine: string): Promise<{ ok: boolean; error?: string }> {
    const item = this.catalog.items.find((entry) => entry.python?.engine === engine);
    if (!item?.python) return { ok: false, error: `Unknown Python engine: ${engine}` };
    if (this.controllers.has(item.id)) return { ok: false, error: 'Already running.' };
    const controller = new AbortController();
    this.controllers.set(item.id, controller);
    const progress = makeProgress(item.id, item.files);
    progress.status = 'verifying';
    progress.stage = 'Repairing Python environment';
    this.progress.set(item.id, progress);
    this.emit();
    try {
      const result = await this.deps.pythonInstaller.repair(item.python, controller.signal, (event) => {
        if (event.stage) progress.stage = event.stage;
        if (event.log) progress.log = [...(progress.log ?? []), event.log].slice(-240);
        if (event.error) progress.error = event.error;
        this.emit();
      });
      if (!result.ok) {
        progress.status = controller.signal.aborted ? 'canceled' : 'failed';
        progress.error = result.error;
        this.emit();
        return result;
      }
      progress.status = 'installed';
      progress.stage = 'Ready';
      progress.files.forEach((file) => {
        file.status = 'installed';
        file.percent = 100;
      });
      mergeProgress(progress);
      this.emit();
      return { ok: true };
    } catch (error) {
      progress.status = controller.signal.aborted ? 'canceled' : 'failed';
      progress.error = error instanceof Error ? error.message : String(error);
      this.emit();
      return { ok: false, error: progress.error };
    } finally {
      this.controllers.delete(item.id);
    }
  }

  async reportBrokenLink(itemId: string, url: string): Promise<void> {
    await fsp.mkdir(path.dirname(this.deps.reportPath), { recursive: true });
    await fsp.appendFile(
      this.deps.reportPath,
      JSON.stringify({ at: this.deps.hooks.now(), itemId, url }) + '\n',
      'utf8',
    );
  }
}
