// Job worker process. Runs with ELECTRON_RUN_AS_NODE, so it is a real separate
// OS process: a render crash never takes the UI down, and the queue survives
// both the worker and the app being killed.
import { existsSync, promises as fsp } from 'node:fs';
import os from 'node:os';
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
import { createVisualsBatchJob, createVisualsJob, type VisualsJobHooks } from '../../src/core/visuals/job';
import { fillGroup, type VisualDeps } from '../../src/core/visuals/service';
import { EntityStore } from '../../src/core/characters/store';
import { CharacterService } from '../../src/core/characters/service';
import { createCharactersJob } from '../../src/core/characters/job';
import { SceneShotStore } from '../../src/core/shots/store';
import { shotLanguageFor } from '../../src/core/shots/presets';
import type { RhymePlan } from '../../src/shared/formats';
import { SceneOverrideStore } from '../../src/core/scene-edit/overrides';
import { MusicPlanStore } from '../../src/core/music/store';
import { planToBedCues } from '../../src/core/music/service';
import { FormatPlanStore } from '../../src/core/formats/service';
import { estimateRhymeWords } from '../../src/core/formats/karaoke';
import { BatchStore } from '../../src/core/batch/store';
import { BATCH_JOB_ID, createBatchJob } from '../../src/core/batch/runner';
import { estimateBatchItem } from '../../src/core/batch/estimate';
import { planVisuals } from '../../src/core/visuals/pacing';
import { parseScript } from '../../src/core/script';
import { writeScript } from '../../src/core/ai/scriptWriter';
import { scriptWriterRequest } from '../../src/core/ai/requests';
import type { NarrationSettings } from '../../src/shared/providers';
import type { VisualSettings } from '../../src/shared/visuals';
import { sceneClipSlot } from '../../src/shared/visuals';
import { musicLibraryDeps, musicRoots } from '../music-library';
import { loadLibrary } from '../../src/core/music/library';
import { buildProjectTimeline, renderOutputDir } from '../../src/core/render/build';
import { createBuildEverythingJob } from '../../src/core/render/job';
import { renderTimeline } from '../../src/core/render/service';
import { RenderStatsStore } from '../../src/core/render/stats';
import { RenderStore } from '../../src/core/render/store';
import { CostLedger } from '../../src/core/costs/ledger';
import { PLACEHOLDER_FILE, placeholderPng } from '../../src/core/build/placeholder';
import { createFfmpegToolchain, type FfmpegToolchainInfo } from '../../src/core/render/ffmpeg';
import { pickEncoder } from '../../src/core/render/encoders';
import { createEdgeSynth, createKokoroSynth } from '../tts-synth';
import { ProcessSupervisor, isAbsoluteExecutable } from '../../src/core/process/supervisor';
import { probeFfmpeg, runFfmpeg } from './ffmpeg-run';
import type { Catalog } from '../../src/shared/providers';
import type { MainToWorker, WorkerToMain } from '../../src/shared/worker-protocol';

interface ParentPort {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort;

function send(message: WorkerToMain): void {
  if (parentPort) parentPort.postMessage(message);
  else if (process.send) process.send(message);
}

function text(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'project';
}

const transientProcesses = new ProcessSupervisor({ logDir: process.env.LOWEND_ENGINE_LOG_DIR });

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
const state: { keys: Record<string, string>; outDir: string; ffmpegPath: string } = {
  keys: {},
  outDir: '',
  ffmpegPath: '',
};

/**
 * The router keeps a reference to this object, so the catalog can be swapped
 * after a settings change without rebuilding the engine.
 */
const catalog: Catalog = { version: 0, currency: 'USD', updatedAt: '', providers: {}, offerings: [] };
let modelRouting: import('../../src/shared/providers').ModelRouting = {};

const log = (message: string): void => {
  console.error(redactSecrets(message));
};

const router = new ProviderRouter({
  catalog,
  adapters: buildAdapters({ edge: createEdgeSynth(log), kokoro: createKokoroSynth(log) }),
  hasKey: (provider) => Boolean(state.keys[provider]),
  apiKeyFor: (provider) => state.keys[provider] ?? null,
  providerEnabled: () => true,
  modelRouting: () => modelRouting,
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
  async joinSegments(files, outputFile, signal) {
    const { path: binary } = await ffmpegInfo();
    const labels = files.map((_, index) => `line${index}`);
    const normalized = labels.map((label, index) =>
      `[${index}:a]aformat=sample_rates=24000:channel_layouts=mono,asetpts=PTS-STARTPTS[${label}]`,
    );
    const concat = labels.map((label) => `[${label}]`).join('') + `concat=n=${files.length}:v=0:a=1[voice]`;
    const result = await runFfmpeg(binary, [
      '-y', '-nostdin', '-loglevel', 'error',
      ...files.flatMap((file) => ['-i', file]),
      '-filter_complex', [...normalized, concat].join(';'), '-map', '[voice]', '-c:a', 'pcm_s16le', outputFile,
    ], { signal, onLine: log }, transientProcesses);
    if (result.code !== 0) throw new Error('FFmpeg could not join the scene voice lines. ' + result.stderr.trim());
  },
  log,
});

const visuals = new VisualStore(db);
const entities = new EntityStore(db);
const shots = new SceneShotStore(db);
const overrides = new SceneOverrideStore(db);
const musicPlans = new MusicPlanStore(db);
const formatPlans = new FormatPlanStore(db);
const batch = new BatchStore(db);

/** Defaults for an unattended batch item: same shape a manual build starts with. */
const BATCH_VISUAL: VisualSettings = { pacing: 'normal', source: 'auto', aspect: '16:9', mood: '' };
const DEFAULT_NARRATION: NarrationSettings = {
  mode: 'one',
  storyteller: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 1 },
  fallback: null,
  characters: {},
  templateId: null,
};

/** Resolved music library tracks (read once per worker process). */
let libraryTracks: { id: string; path: string | null; durationSec: number }[] = [];

/** Resolve a saved track id to its file on disk, for the music cues. */
function resolveMusicTrack(trackId: string): { path: string; durationSec: number } | null {
  const track = libraryTracks.find((entry) => entry.id === trackId);
  return track?.path ? { path: track.path, durationSec: track.durationSec } : null;
}

/** A missing music folder is not an error: the plan then renders with warnings. */
async function refreshMusicLibrary(): Promise<void> {
  const roots = musicRoots({ resources: process.cwd(), userData: state.outDir || process.cwd() });
  const view = await loadLibrary(musicLibraryDeps(roots)).catch(() => null);
  libraryTracks = view?.tracks ?? [];
}
void refreshMusicLibrary();

const characters = new CharacterService({
  store: entities,
  router,
  outDir: (projectId) => path.join(state.outDir, 'characters', safeId(projectId)),
  saveFile: (file, bytes) => fsp.writeFile(file, bytes),
  mkdirp: async (dir) => {
    await fsp.mkdir(dir, { recursive: true });
  },
  readFile: (file) => fsp.readFile(file).then((buffer) => new Uint8Array(buffer)),
  isImageReady: () => router.usableOfferings('image').length > 0,
  log,
});

/** Which sources can actually run right now (a key or a keyless engine). */
const availableSources = {
  get stock() {
    return router.usableOfferings('stock').length > 0;
  },
  get ai() {
    return router.usableOfferings('image').length > 0;
  },
};

// ----- render -----
const renderStats = new RenderStatsStore(db);
const renderStore = new RenderStore(db);
const ledger = new CostLedger(db);

/** FFmpeg is probed once per worker process; a missing binary fails the step. */
const ffmpegToolchain = createFfmpegToolchain({
  explicitPath: () => state.ffmpegPath || process.env.LOWEND_FFMPEG || null,
  resourcesPath: (process as { resourcesPath?: string }).resourcesPath ?? null,
  repoRoot: process.cwd(),
  exists: (file) =>
    fsp.access(file).then(
      () => true,
      () => false,
    ),
  run: (file, args) => probeFfmpeg(file, args, transientProcesses),
});

async function ffmpegInfo(): Promise<FfmpegToolchainInfo> {
  return ffmpegToolchain.info();
}

const renderJob = createBuildEverythingJob({
  clipForScene(projectId, sceneIdx) {
    const clip = visuals.get(projectId, sceneClipSlot(sceneIdx));
    return clip && existsSync(clip.path) ? clip.path : null;
  },
  async voiceScene(projectId, scene, settingsInput, signal) {
    const info = await narration.renderScene({ projectId, scene, settings: settingsInput, signal });
    if (!info.scenePath) throw new Error('voice for scene ' + (scene.idx + 1) + ' could not be joined into one file');
    return { durationSec: info.durationSec };
  },
  async picture(projectId, group, settingsInput, references, signal) {
    // The shot and the per-scene override are read here, not threaded through the
    // job params: a running build keeps the snapshot it started with.
    const anchorIdx = group.scenes[0]?.idx ?? 0;
    const shot = shots.get(projectId, anchorIdx);
    const asset = await fillGroup(
      {
        store: visuals,
        router,
        outDir: (id) => path.join(state.outDir, 'visuals', safeId(id)),
        saveFile: (file, bytes) => fsp.writeFile(file, bytes),
        mkdirp: async (dir) => {
          await fsp.mkdir(dir, { recursive: true });
        },
        available: availableSources,
        exists: existsSync,
        readFile: (file) => fsp.readFile(file).then((buffer) => new Uint8Array(buffer)),
        log,
      },
      {
        projectId,
        group,
        settings: settingsInput,
        references,
        shotLanguage: shot ? shotLanguageFor(shot) : null,
        prefer: overrides.imageFor(projectId, anchorIdx),
      },
    );
    if (signal.aborted) throw new Error('stopped');
    return { path: asset.path };
  },
  references(projectId, scene) {
    return characters.referencesForScene(projectId, scene.characterNames ?? [], scene.placeName ?? null);
  },
  async buildTimeline(options) {
    await refreshMusicLibrary();
    return buildProjectTimeline(
      {
        sceneAudio,
        visuals,
        shots: (projectId) => shots.map(projectId),
        durationOverride: (projectId, sceneIdx) => overrides.durationFor(projectId, sceneIdx),
        music: (projectId) => {
          const plan = musicPlans.get(projectId);
          return plan ? planToBedCues(plan, resolveMusicTrack) : { beds: [], sfx: [] };
        },
        words: (projectId) => {
          // A rhyme's karaoke plan is timed from its own lyric, not from whisper.
          const rhyme = formatPlans.get<RhymePlan>(projectId, 'rhyme');
          return rhyme && rhyme.settings.karaoke ? estimateRhymeWords(rhyme) : [];
        },
      },
      options,
    );
  },
  outputDir(projectId, preview) {
    return renderOutputDir(state.outDir, projectId, preview);
  },
  fileSize: (file) =>
    fsp.stat(file).then(
      (stat) => stat.size,
      () => 0,
    ),
  spentUsd: (projectId, since) => ledger.actualSince(projectId, since),
  async placeholder(outputDir) {
    const file = path.join(outputDir, PLACEHOLDER_FILE);
    await fsp.mkdir(outputDir, { recursive: true });
    const exists = await fsp.access(file).then(
      () => true,
      () => false,
    );
    if (!exists) await fsp.writeFile(file, placeholderPng());
    return file;
  },
  async render(timeline, signal, onProgress, meta) {
    const info = await ffmpegInfo();
    const result = await renderTimeline(
      {
        ffmpegPath: info.path,
        machine: os.hostname() || 'this-machine',
        stats: renderStats,
        mkdirp: async (dir) => {
          await fsp.mkdir(dir, { recursive: true });
        },
        writeFile: (file, data) => fsp.writeFile(file, data),
        readFile: (file) => fsp.readFile(file).then((buffer) => new Uint8Array(buffer)),
        run: (file, args, options) => runFfmpeg(file, args, options, transientProcesses),
        onProgress,
        log,
      },
      timeline,
      meta?.encoderPreference === 'cpu' ? pickEncoder([]) : info.encoder,
      signal,
    );
    const size = await fsp.stat(result.mp4Path).then(
      (stat) => stat.size,
      () => 0,
    );
    const actualUsd = meta ? ledger.actualSince(timeline.projectId, meta.startedAt) : 0;
    renderStore.save({
      id: path.basename(path.dirname(timeline.output.mp4Path)) + '-' + Date.now(),
      projectId: timeline.projectId,
      mp4Path: result.mp4Path,
      srtPath: result.srtPath,
      durationSec: result.durationSec,
      encoder: result.encoder,
      preview: timeline.output.mp4Path.includes(path.sep + 'preview' + path.sep),
      createdAt: Date.now(),
      mode: meta?.mode ?? 'full',
      fileSizeBytes: size,
      actualUsd,
      estimateLowUsd: meta?.lowUsd ?? 0,
      estimateHighUsd: meta?.highUsd ?? 0,
      failedScenes: meta?.failedScenes ?? [],
    });
    return result;
  },
});

/** The visuals deps are shared by the fill and regenerate jobs. */
const visualDeps: VisualDeps = {
  store: visuals,
  exists: existsSync,
  router,
  outDir: (projectId) => path.join(state.outDir, 'visuals', safeId(projectId)),
  saveFile: (file, bytes) => fsp.writeFile(file, bytes),
  mkdirp: async (dir) => {
    await fsp.mkdir(dir, { recursive: true });
  },
  available: availableSources,
  readFile: (file) => fsp.readFile(file).then((buffer) => new Uint8Array(buffer)),
  log,
};

/** References + shot + override, resolved per scene for both visual jobs. */
const visualHooks: VisualsJobHooks = {
  references: (projectId, scene) =>
    characters.referencesForScene(projectId, scene.characterNames ?? [], scene.placeName ?? null),
  shotLanguage: (projectId, sceneIdx) => {
    const shot = shots.get(projectId, sceneIdx);
    return shot ? shotLanguageFor(shot) : null;
  },
  prefer: (projectId, sceneIdx) => overrides.imageFor(projectId, sceneIdx),
};

const definitions = {
  ...DEFINITIONS,
  [BATCH_JOB_ID]: createBatchJob({
    settings: batch.settings(),
    estimate: (item) => estimateBatchItem({ router, visual: BATCH_VISUAL }, item),
    onItem(item, phase, detail) {
      if (phase === 'start') batch.update(item.id, { status: 'running', error: null });
      else if (phase === 'done') batch.update(item.id, { status: 'done', costUsd: detail?.costUsd ?? 0, error: null });
      else batch.update(item.id, { status: 'failed', error: detail?.error ?? 'failed' });
    },
    /**
     * One item is the ordinary build: script, voice, pictures, timeline, MP4. The
     * batch reuses the render job's own steps instead of re-implementing them, so
     * an item behaves exactly like a manual build.
     */
    async runItem(item, ctx) {
      const projectId = 'batch-' + item.id;
      let spent = 0;
      const script =
        item.kind === 'script'
          ? item.body
          : (
              await writeScript(router, {
                projectId,
                topic: item.body,
                minutes: item.minutes,
                tone: item.tone,
                facts: item.facts,
              })
            ).script;
      if (item.kind === 'topic') {
        const priced = router.estimate(
          scriptWriterRequest({
            projectId,
            topic: item.body,
            minutes: item.minutes,
            tone: item.tone,
            facts: item.facts,
          }),
          { projectId, action: 'batch-script' },
        );
        spent += priced.estimate?.amount ?? 0;
      }

      const parsed = parseScript(script);
      if (parsed.scenes.length === 0) throw new Error('The script produced no scenes.');
      const castNames = new Map(parsed.cast.map((entity) => [entity.id, entity.name]));
      const placeNames = new Map(parsed.places.map((entity) => [entity.id, entity.name]));

      const steps = renderJob.build({
        projectId,
        preview: false,
        nonce: item.id,
        scenes: parsed.scenes.map((scene) => ({
          idx: scene.idx,
          chapter: scene.chapter,
          narration: scene.narration,
          dialogue: scene.dialogue.map((line) => ({ speaker: line.speaker, text: line.text })),
          imgPrompt: scene.imgPrompt,
          characterNames: scene.characterIds.map((id) => castNames.get(id) ?? '').filter(Boolean),
          placeName: scene.placeId ? (placeNames.get(scene.placeId) ?? null) : null,
        })),
        narration: DEFAULT_NARRATION,
        visual: BATCH_VISUAL,
        width: 1920,
        height: 1080,
        fps: 30,
        crossfadeSec: 0.6,
        burnCaptions: true,
        outputDir: renderOutputDir(state.outDir, projectId, false),
      });

      for (const step of steps) await step.run(ctx);
      const pictureCost = router.estimate(
        { kind: 'image', prompt: 'x'.repeat(400), count: 1, aspect: BATCH_VISUAL.aspect },
        { projectId, action: 'batch-picture' },
      );
      const pictures = planVisuals(
        parsed.scenes.map((scene) => ({
          idx: scene.idx,
          chapter: scene.chapter,
          narration: scene.narration,
          imgPrompt: scene.imgPrompt,
        })),
        BATCH_VISUAL,
      ).pictureCount;
      spent += (pictureCost.estimate?.amount ?? 0) * pictures;
      return { costUsd: Math.round(spent * 1e6) / 1e6, note: parsed.scenes.length + ' scene(s)' };
    },
  }),
  'characters.generate': createCharactersJob(characters),
  'visuals.fill': createVisualsJob(visualDeps, visualHooks),
  'visuals.batch': createVisualsBatchJob(visualDeps, visualHooks),
  'narration.render': createNarrationJob({ service: narration }),
  'render.build': renderJob,
  'captions.export': createCaptionsJob({
    store: sceneAudio,
    writeFile: (file, data) => fsp.writeFile(file, data),
    readFile: (file) => fsp.readFile(file, 'utf8'),
    exists: (file) =>
      fsp.access(file).then(
        () => true,
        () => false,
      ),
    exec: async (file, args) => {
      if (!isAbsoluteExecutable(file)) {
        throw new Error(`Refusing to run Whisper: executable path must be absolute (${file}).`);
      }
      await fsp.access(file).catch(() => {
        throw new Error(`Whisper was not found at ${file}.`);
      });
      return new Promise((resolve, reject) => {
        const id = `whisper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        transientProcesses.start({
          id,
          kind: 'whisper',
          label: 'Whisper',
          transient: true,
          logName: 'whisper',
          command: file,
          args,
          cwd: path.dirname(file),
          onChild: (child) => {
            let stdout = '';
            let stderr = '';
            child.stdout?.setEncoding('utf8');
            child.stderr?.setEncoding('utf8');
            child.stdout?.on('data', (chunk: string) => {
              stdout = (stdout + chunk).slice(-32 * 1024 * 1024);
            });
            child.stderr?.on('data', (chunk: string) => {
              stderr = (stderr + chunk).slice(-32 * 1024 * 1024);
            });
            child.once('error', reject);
            child.once('close', (code) => resolve({ code: code ?? 0, stdout, stderr }));
          },
        });
      });
    },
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
  await transientProcesses.stopAll();
  send({ type: 'stopped' });
  try {
    db.close();
  } catch {
    /* already closed */
  }
  process.exit(0);
}

let keysReceived = false;
let engineStarted = false;

function startWhenConfigured(): void {
  if (engineStarted || !state.outDir || !keysReceived) return;
  engineStarted = true;
  engine.start().catch((err) => {
    send({ type: 'error', message: 'engine stopped: ' + text(err) });
  });
}

async function handle(message: MainToWorker): Promise<void> {
  switch (message.type) {
    case 'config': {
      state.outDir = message.outDir ?? '';
      modelRouting = message.modelRouting ?? {};
      if (typeof message.ffmpegPath === 'string') {
        if (message.ffmpegPath !== state.ffmpegPath) {
          state.ffmpegPath = message.ffmpegPath;
          ffmpegToolchain.reset();
        }
      }
      if (message.catalog) {
        const parsed = parseCatalog(message.catalog);
        catalog.version = parsed.catalog.version;
        catalog.currency = parsed.catalog.currency;
        catalog.updatedAt = parsed.catalog.updatedAt;
        catalog.providers = parsed.catalog.providers;
        catalog.offerings = parsed.catalog.offerings;
        for (const issue of parsed.issues.slice(0, 10)) log('catalog: ' + issue);
      }
      startWhenConfigured();
      break;
    }
    case 'keys':
      state.keys = message.keys ?? {};
      keysReceived = true;
      startWhenConfigured();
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

if (parentPort) {
  parentPort.on('message', (event) => {
    void handle(event.data as MainToWorker);
  });
} else {
  process.on('message', (raw) => {
    void handle(raw as MainToWorker);
  });
}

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
