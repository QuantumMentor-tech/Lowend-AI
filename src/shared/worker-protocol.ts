// Messages between the Electron main process and the job worker process.
import type { JobEvent } from './types';
import type { ModelRouting } from './providers';

export type MainToWorker =
  | { type: 'start'; jobId: string; kind: string; params: Record<string, unknown>; title?: string }
  /** Decrypted API keys, memory only (never written to the database). */
  | { type: 'keys'; keys: Record<string, string> }
  /** Output folder for rendered audio + the catalog the worker should use. */
  | { type: 'config'; outDir: string; catalog?: unknown; ffmpegPath?: string; modelRouting?: ModelRouting }
  | { type: 'pause'; jobId: string }
  | { type: 'resume'; jobId: string }
  | { type: 'cancel'; jobId: string }
  | { type: 'ping' }
  | { type: 'shutdown' };

export type WorkerToMain =
  | { type: 'ready'; recovered: string[] }
  | { type: 'started'; jobId: string }
  | { type: 'event'; event: JobEvent }
  | { type: 'error'; message: string }
  | { type: 'pong'; at: number }
  | { type: 'stopped' };
