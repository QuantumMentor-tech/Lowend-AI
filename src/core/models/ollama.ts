import type { ProcessSupervisor } from '../process/supervisor';
import type { OllamaPullLine } from '../../shared/models';

export type SpawnLike = (command: string, args: readonly string[], options: Record<string, unknown>) => import('node:child_process').ChildProcess;

export interface OllamaDeps {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  supervisor: ProcessSupervisor;
  spawnProcess: SpawnLike;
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
    if (existing?.status().running) return { ok: true };
    deps.supervisor.start({
      id: 'ollama',
      kind: 'ollama',
      label: 'Ollama server',
      spawn: () =>
        deps.spawnProcess('ollama', ['serve'], {
          windowsHide: true,
          env: { ...process.env, ...(modelsDir ? { OLLAMA_MODELS: modelsDir } : {}) },
          stdio: 'ignore',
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
