import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ProcessSupervisor } from '../process/supervisor';

interface WorkflowManifest {
  workflows: Array<{
    id: string;
    kind: string;
    path: string;
    models: Array<{ directory: string; file: string }>;
  }>;
}

export interface ComfyOutput {
  bytes: Uint8Array;
  mime: string;
  filename: string;
  node: string;
}

export interface ComfyManagerOptions {
  folder(): string;
  baseUrl(): string;
  workflowsDir: string;
  supervisor: ProcessSupervisor;
  logDir?: string;
  fetch: typeof fetch;
  log?(message: string): void;
  sleep(ms: number): Promise<void>;
  now?(): number;
}

function mimeFor(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return ext === '.mp4'
    ? 'video/mp4'
    : ext === '.webm'
      ? 'video/webm'
      : ext === '.gif'
        ? 'image/gif'
        : ext === '.mp3'
          ? 'audio/mpeg'
          : ext === '.flac'
            ? 'audio/flac'
            : ext === '.wav'
              ? 'audio/wav'
              : ext === '.png'
                ? 'image/png'
                : ext === '.webp'
                  ? 'image/webp'
                  : 'image/jpeg';
}

/**
 * Owns the ComfyUI child process, health checking, workflow submission and output
 * collection. The engine is optional; missing folders/binaries produce install hints.
 */
export class ComfyUiManager {
  private readonly manifest: WorkflowManifest;

  constructor(private readonly deps: ComfyManagerOptions) {
    this.manifest = JSON.parse(
      fs.readFileSync(path.join(deps.workflowsDir, 'manifest.json'), 'utf8'),
    ) as WorkflowManifest;
  }

  private get id(): string {
    return 'comfyui';
  }

  private port(): number {
    try {
      return Number(new URL(this.deps.baseUrl()).port) || 8188;
    } catch {
      return 8188;
    }
  }

  private launch(): { python: string; main: string; cwd: string } {
    const folder = this.deps.folder();
    if (!folder || !fs.existsSync(folder)) {
      throw new Error('ComfyUI is not configured. Pick the ComfyUI folder in Setup Center first.');
    }
    const mainCandidates = [path.join(folder, 'main.py'), path.join(folder, 'ComfyUI', 'main.py')];
    const main = mainCandidates.find((candidate) => fs.existsSync(candidate));
    if (!main) {
      throw new Error('This folder has no ComfyUI main.py. Pick the folder that contains ComfyUI.');
    }
    const cwd = path.dirname(main);
    const pythonCandidates = [
      path.join(cwd, 'python_embeded', 'python.exe'),
      path.join(cwd, '..', 'python_embeded', 'python.exe'),
      path.join(cwd, 'venv', 'Scripts', 'python.exe'),
      path.join(cwd, '.venv', 'Scripts', 'python.exe'),
      path.join(cwd, 'python.exe'),
    ];
    const python = pythonCandidates.find((candidate) => fs.existsSync(candidate));
    if (!python) {
      throw new Error(
        'ComfyUI has no private Python found (python_embeded, venv, or .venv). Install ComfyUI Portable or its virtualenv first.',
      );
    }
    return { python, main, cwd };
  }

  async healthy(): Promise<boolean> {
    try {
      const response = await this.deps.fetch(`${this.deps.baseUrl().replace(/\/$/, '')}/system_stats`, {
        method: 'GET',
        signal: AbortSignal.timeout(2500),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async ensureRunning(): Promise<void> {
    if (await this.healthy()) return;
    const { python, main, cwd } = this.launch();
    this.deps.log?.(`starting ComfyUI: ${python} ${main}`);
    this.deps.supervisor.start({
      id: this.id,
      kind: 'comfyui',
      label: 'ComfyUI',
      command: python,
      args: [main, '--listen', '127.0.0.1', '--port', String(this.port())],
      cwd,
      logName: 'comfyui',
      logDir: this.deps.logDir,
      port: this.port(),
      reuseExisting: true,
      health: { check: `${this.deps.baseUrl().replace(/\/$/, '')}/system_stats`, checkMs: 5000 },
      restart: { maxAttempts: 3, baseDelayMs: 2000, maxDelayMs: 15000 },
      stop: { timeoutMs: 5000 },
    });
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (await this.healthy()) return;
      await this.deps.sleep(500);
    }
    throw new Error('ComfyUI did not become healthy. Check the ComfyUI log in the app logs folder.');
  }

  async stop(): Promise<void> {
    await this.deps.supervisor.get(this.id)?.stop();
  }

  workflow(id: string): Record<string, unknown> {
    const entry = this.manifest.workflows.find((item) => item.id === id);
    if (!entry) throw new Error(`Unknown ComfyUI workflow: ${id}`);
    return JSON.parse(fs.readFileSync(path.join(this.deps.workflowsDir, entry.path), 'utf8')) as Record<
      string,
      unknown
    >;
  }

  private bind(workflow: Record<string, unknown>, values: Record<string, unknown>): Record<string, unknown> {
    const text = JSON.stringify(workflow);
    const replaced = text
      .replace(/"\{\{(\w+)\}\}"/g, (whole, key: string) =>
        values[key] === undefined ? whole : JSON.stringify(values[key]),
      )
      .replace(/\{\{(\w+)\}\}/g, (whole, key: string) =>
        values[key] === undefined ? whole : String(values[key]),
      );
    const parsed = JSON.parse(replaced) as Record<string, unknown>;
    for (const node of Object.values(parsed)) {
      const inputs = (node as { inputs?: Record<string, unknown> }).inputs;
      if (!inputs) continue;
      for (const [key, value] of Object.entries(inputs)) {
        if (typeof value === 'string' && /^\{\{\w+\}\}$/.test(value)) {
          throw new Error(`Missing workflow value: ${key}`);
        }
      }
    }
    return parsed;
  }

  private async prompt(workflow: Record<string, unknown>): Promise<string> {
    const response = await this.deps.fetch(`${this.deps.baseUrl().replace(/\/$/, '')}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`ComfyUI rejected the workflow (HTTP ${response.status}): ${text.slice(0, 300)}`);
    const json = JSON.parse(text) as { prompt_id?: string; error?: { message?: string } };
    if (!json.prompt_id) throw new Error(json.error?.message ?? 'ComfyUI returned no prompt id.');
    return json.prompt_id;
  }

  private async waitFor(promptId: string, timeoutMs: number): Promise<Record<string, unknown>> {
    const started = this.deps.now?.() ?? Date.now();
    while ((this.deps.now?.() ?? Date.now()) - started < timeoutMs) {
      const response = await this.deps.fetch(
        `${this.deps.baseUrl().replace(/\/$/, '')}/history/${encodeURIComponent(promptId)}`,
        { method: 'GET', signal: AbortSignal.timeout(5000) },
      );
      if (response.ok) {
        const json = (await response.json()) as Record<string, Record<string, unknown>>;
        const entry = json[promptId];
        if (entry) return entry;
      }
      await this.deps.sleep(500);
    }
    throw new Error('ComfyUI timed out waiting for the workflow output.');
  }

  async generate(
    workflowId: string,
    values: Record<string, unknown>,
    timeoutMs = 30 * 60 * 1000,
  ): Promise<ComfyOutput> {
    await this.ensureRunning();
    const bound = this.bind(this.workflow(workflowId), values);
    const promptId = await this.prompt(bound);
    const history = await this.waitFor(promptId, timeoutMs);
    const status = history.status as { status_str?: string; messages?: unknown } | undefined;
    if (status?.status_str === 'error') {
      throw new Error(`ComfyUI workflow failed: ${JSON.stringify(status.messages ?? status).slice(0, 500)}`);
    }
    const outputs = (history.outputs ?? {}) as Record<string, Record<string, unknown>>;
    for (const [node, output] of Object.entries(outputs)) {
      for (const value of Object.values(output)) {
        if (!Array.isArray(value)) continue;
        for (const item of value) {
          const file = item as { filename?: string; subfolder?: string; type?: string };
          if (!file.filename) continue;
          const query = new URLSearchParams({
            filename: file.filename,
            subfolder: file.subfolder ?? '',
            type: file.type ?? 'output',
          });
          const res = await this.deps.fetch(
            `${this.deps.baseUrl().replace(/\/$/, '')}/view?${query.toString()}`,
            { method: 'GET', signal: AbortSignal.timeout(120_000) },
          );
          if (!res.ok) continue;
          return {
            bytes: new Uint8Array(await res.arrayBuffer()),
            mime: mimeFor(file.filename),
            filename: file.filename,
            node,
          };
        }
      }
    }
    throw new Error('ComfyUI finished but returned no downloadable output.');
  }

  checkModels(): { ok: boolean; missing: string[]; hint?: string } {
    const folder = this.deps.folder();
    if (!folder || !fs.existsSync(folder)) {
      return { ok: false, missing: [], hint: 'Pick the ComfyUI folder in Setup Center.' };
    }
    const missing: string[] = [];
    for (const workflow of this.manifest.workflows) {
      for (const model of workflow.models) {
        const file = path.join(folder, 'models', model.directory, model.file);
        if (!fs.existsSync(file)) missing.push(path.relative(folder, file));
      }
    }
    return {
      ok: missing.length === 0,
      missing: [...new Set(missing)],
      hint:
        missing.length === 0
          ? undefined
          : 'Open Components and models to download the missing Wan/FLUX/ACE-Step files.',
    };
  }
}
