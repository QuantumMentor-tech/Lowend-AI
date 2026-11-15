// Job worker process. Runs with ELECTRON_RUN_AS_NODE, so it is a real separate
// OS process: a render crash never takes the UI down, and the queue survives
// both the worker and the app being killed.
import { execFile } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase } from '../../src/core/db/sqlite';
import { JobEngine } from '../../src/core/jobs/engine';
import { DEFINITIONS } from '../../src/core/jobs/definitions';
import { JobStore } from '../../src/core/jobs/store';
import { redactSecrets } from '../../src/core/logging/redact';
import { buildAdapters } from '../../src/core/providers/registry';
import { ProviderRouter } from '../../src/core/providers/router';
import { parseCatalog } from '../../src/core/providers/catalog';
import { NarrationService } from '../../src/core/narration/service';
import { SceneAudioStore } from '../../src/core/narration/store';
import { createCaptionsJob, createNarrationJob } from '../../src/core/narration/jobs';
import { VisualStore } from '../../src/core/visuals/store';
import { createVisualsJob } from '../../src/core/visuals/job';
import { createEdgeSynth, createKokoroSynth } from '../tts-synth';
import type { Catalog } from '../../src/shared/providers';
import type { MainToWorker, WorkerToMain } from '../../src/shared/worker-protocol';

function send(message: WorkerToMain): void {
  if (process.send) process.send(message);
}

function text(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'project';
}

const dbPath = process.env.LOWEND_DB_PATH;
if (!dbPath) {
  send({ type: 'error', message: 'LOWEND_DB_PATH is not set' });
  process.exit(1);
}

const db = openDatabase(dbPath);
migrate(db, MIGRATIONS);
const store = new JobStore(db);
const sceneAudio = new SceneAudioStore(db);

/** Memory-only state pushed by the main process. */
const state: { keys: Record<string, string>; outDir: string } = { keys: {}, outDir: '' };

/**
 * The router keeps a reference to this object, so the catalog can be swapped
 * after a settings change without rebuilding the engine.
 */
const catalog: Catalog = { version: 0, currency: 'USD', updatedAt: '', providers: {}, offerings: [] };

const log = (message: string): void => {
  console.error(redactSecrets(message));
};

const router = new ProviderRouter({
  catalog,
  adapters: buildAdapters({ edge: createEdgeSynth(log), kokoro: createKokoroSynth(log) }),
  hasKey: (provider) => Boolean(state.keys[provider]),
  apiKeyFor: (provider) => state.keys[provider] ?? null,
  providerEnabled: () => true,
  fetch: (url, init) => fetch(url, init),
  logger: log,
});

const narration = new NarrationService({
  router,
  store: sceneAudio,
  outDir: (projectId) => path.join(state.outDir, 'narration', safeId(projectId)),
  writeFile: (file, data) => fsp.writeFile(file, data),
  mkdirp: async (dir) => {
    await fsp.mkdir(dir, { recursive: true });
  },
  log,
});

const visuals = new VisualStore(db);

/** Which sources can actually run right now (a key or a keyless engine). */
const availableSources = {
  get stock() {
    return router.usableOfferings('stock').length > 0;
  },
  get ai() {
    return router.usableOfferings('image').length > 0;
  },
};

const definitions = {
  ...DEFINITIONS,
  'visuals.fill': createVisualsJob({
    store: visuals,
    router,
    outDir: (projectId) => path.join(state.outDir, 'visuals', safeId(projectId)),
    saveFile: (file, bytes) => fsp.writeFile(file, bytes),
    mkdirp: async (dir) => {
      await fsp.mkdir(dir, { recursive: true });
    },
    available: availableSources,
    log,
  }),
  'narration.render': createNarrationJob({ service: narration }),
  'captions.export': createCaptionsJob({
    store: sceneAudio,
    writeFile: (file, data) => fsp.writeFile(file, data),
    readFile: (file) => fsp.readFile(file, 'utf8'),
    exists: (file) =>
      fsp.access(file).then(
        () => true,
        () => false,
      ),
    exec: (file, args) =>
      new Promise((resolve) => {
        execFile(file, args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
          const code =
            err && typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : err ? 1 : 0;
          resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
        });
      }),
  }),
};

const engine = new JobEngine({
  store,
  definitions,
  emit: (event) => send({ type: 'event', event }),
  log,
  idleMs: 500,
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await engine.stop();
  } catch (err) {
    console.error('engine stop failed', text(err));
  }
  send({ type: 'stopped' });
  try {
    db.close();
  } catch {
    /* already closed */
  }
  process.exit(0);
}

async function handle(message: MainToWorker): Promise<void> {
  switch (message.type) {
    case 'config': {
      state.outDir = message.outDir ?? '';
      if (message.catalog) {
        const parsed = parseCatalog(message.catalog);
        catalog.version = parsed.catalog.version;
        catalog.currency = parsed.catalog.currency;
        catalog.updatedAt = parsed.catalog.updatedAt;
        catalog.providers = parsed.catalog.providers;
        catalog.offerings = parsed.catalog.offerings;
        for (const issue of parsed.issues.slice(0, 10)) log('catalog: ' + issue);
      }
      break;
    }
    case 'keys':
      state.keys = message.keys ?? {};
      break;
    case 'start': {
      try {
        engine.enqueue(message.kind, message.params ?? {}, { id: message.jobId, title: message.title });
        send({ type: 'started', jobId: message.jobId });
      } catch (err) {
        send({ type: 'error', message: 'start failed: ' + text(err) });
      }
      break;
    }
    case 'pause':
      store.requestPause(message.jobId, Date.now());
      break;
    case 'resume':
      store.requestResume(message.jobId, Date.now());
      engine.wakeUp();
      break;
    case 'cancel':
      store.requestCancel(message.jobId, Date.now());
      engine.wakeUp();
      break;
    case 'ping':
      send({ type: 'pong', at: Date.now() });
      break;
    case 'shutdown':
      await shutdown();
      break;
    default:
      break;
  }
}

process.on('message', (raw) => {
  void handle(raw as MainToWorker);
});

process.on('disconnect', () => {
  void shutdown();
});

process.on('uncaughtException', (err) => {
  send({ type: 'error', message: 'uncaught: ' + text(err) });
  console.error(text(err));
});

process.on('unhandledRejection', (reason) => {
  send({ type: 'error', message: 'unhandled rejection: ' + text(reason) });
});

const recovered = engine.recover();
send({ type: 'ready', recovered });

engine.start().catch((err) => {
  send({ type: 'error', message: 'engine stopped: ' + text(err) });
});
