import type { ProcessSupervisor } from '../process/supervisor';
import type { OllamaPullLine } from '../../shared/models';

export type SpawnLike = (command: string, args: readonly string[], options: Record<string, unknown>) => import('node:child_process').ChildProcess;

export interface OllamaDeps {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  supervisor: ProcessSupervisor;
  spawnProcess: SpawnLike;
  /** Absolute path to ollama.exe/ollama; null means it was not found. */
  executable(): string | null;
  logDir?: string;
  /** Defaults to the standard Ollama port (11434). */
  port?: number;
  /** Defaults to the standard Ollama health endpoint. */
  healthUrl?: string;
  now(): number;
}

export interface OllamaPullOptions {
  tag: string;
  modelsDir: string;
  signal: AbortSignal;
  onLine(line: OllamaPullLine): void;
}

/** Ensure the app's own Ollama server is running with the chosen model folder. */
export function startOllama(deps: OllamaDeps, modelsDir: string): { ok: boolean; error?: string } {
  try {
    const existing = deps.supervisor.get('ollama');
    if (existing) {
      const status = existing.status();
      if (!status.running && (status.state === 'failed' || status.state === 'stopped')) void existing.start();
      return { ok: true };
    }
    const executable = deps.executable();
    if (!executable) {
      return {
        ok: false,
        error:
          'Ollama was not found. Install Ollama or set LOWEND_OLLAMA to the full path of ollama.exe, then reload the app.',
      };
    }
    const env = { ...process.env, ...(modelsDir ? { OLLAMA_MODELS: modelsDir } : {}) };
    deps.supervisor.start({
      id: 'ollama',
      kind: 'ollama',
      label: 'Ollama server',
      command: executable,
      args: ['serve'],
      env,
      logDir: deps.logDir,
      port: deps.port ?? 11434,
      reuseExisting: true,
      health: { check: deps.healthUrl ?? 'http://127.0.0.1:11434/api/version', checkMs: 5000 },
      spawn: () =>
        deps.spawnProcess(executable, ['serve'], {
          windowsHide: true,
          env,
          stdio: 'pipe',
        }),
      restart: { maxAttempts: 3, baseDelayMs: 1000 },
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Pull a model through Ollama's streaming local HTTP API (plain files do not work). */
export async function pullOllamaModel(deps: OllamaDeps, options: OllamaPullOptions): Promise<{ ok: boolean; error?: string }> {
  const started = startOllama(deps, options.modelsDir);
  if (!started.ok) return started;
  const base = 'http://127.0.0.1:11434';
  try {
    const response = await deps.fetch(`${base}/api/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: options.tag, stream: true }),
      signal: options.signal,
    });
    if (!response.ok) return { ok: false, error: `Ollama API returned HTTP ${response.status}.` };
    const body = response.body as ReadableStream<Uint8Array> | null;
    if (!body) return { ok: false, error: 'Ollama API returned no stream.' };
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line) as OllamaPullLine;
          options.onLine(parsed);
          if (parsed.error) return { ok: false, error: parsed.error };
        } catch {
          options.onLine({ status: line });
        }
      }
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return { ok: false, error: 'Canceled.' };
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
