import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { ProcessSupervisor } from '../../src/core/process/supervisor';
import { pullOllamaModel, startOllama, type SpawnLike } from '../../src/core/models/ollama';

function stream(lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(encoder.encode(line + '\n'));
      controller.close();
    },
  });
}

function deps(fetch: (url: string, init?: RequestInit) => Promise<Response>, spawnProcess: SpawnLike) {
  return {
    fetch,
    supervisor: new ProcessSupervisor(),
    spawnProcess,
    executable: () => process.execPath,
    port: 0,
    healthUrl: 'http://127.0.0.1:9/api/version',
    now: Date.now,
  };
}

const fakeSpawn: SpawnLike = () => Object.assign(new EventEmitter(), { kill: vi.fn(), connected: false }) as never;

describe('Ollama integration', () => {
  it('starts the server with OLLAMA_MODELS set to the chosen folder', async () => {
    const spawn = vi.fn(fakeSpawn);
    const result = startOllama(deps(async () => response(''), spawn), 'C:/models/ollama');
    expect(result.ok).toBe(true);
    for (let i = 0; i < 100 && spawn.mock.calls.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(spawn).toHaveBeenCalledWith(process.execPath, ['serve'], expect.objectContaining({
      env: expect.objectContaining({ OLLAMA_MODELS: 'C:/models/ollama' }),
    }));
  });

  it('streams pull progress through the local API', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      body: stream(['{"status":"pulling","completed":1,"total":2}', '{"status":"success"}']),
    })) as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    const lines: string[] = [];
    const result = await pullOllamaModel(deps(fetch, fakeSpawn), {
      tag: 'qwen2.5:1.5b',
      modelsDir: '',
      signal: new AbortController().signal,
      onLine: (line) => lines.push(line.status),
    });
    expect(result.ok).toBe(true);
    expect(lines).toEqual(['pulling', 'success']);
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:11434/api/pull', expect.objectContaining({ method: 'POST' }));
  });

  it('surfaces pull errors from Ollama', async () => {
    const fetch = (async () => ({
      ok: true,
      status: 200,
      body: stream(['{"status":"error","error":"model not found"}']),
    })) as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    const result = await pullOllamaModel(deps(fetch, fakeSpawn), {
      tag: 'missing',
      modelsDir: '',
      signal: new AbortController().signal,
      onLine: () => undefined,
    });
    expect(result).toEqual({ ok: false, error: 'model not found' });
  });
});

function response(_body: string): Response {
  return { ok: true, status: 200 } as Response;
}
