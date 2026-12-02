import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type {
  ModelProgress,
  ModelPythonSpec,
  PythonEnvironmentStatus,
  PythonGpuStatus,
  PythonRuntimeStatus,
  PythonTorchBackend,
} from '../../shared/models';
import { downloadFile, makeProgress, type DownloadHooks } from '../models/downloader';
import { extractArchive } from '../models/extract';
import {
  isAbsoluteExecutable,
  type EngineHandle,
  type EngineStartOptions,
  type ProcessSupervisor,
} from '../process/supervisor';

export const PRIVATE_PYTHON_VERSION = '3.12.10';
const GET_PIP_SHA256 = '356e0d0de21cdc348c3394084d90939b85e4246c4d14c76aee6ca4f46646ea98';

export const PYTHON_EMBEDDABLE_BUILDS: Record<string, { file: string; sha256: string }> = {
  x64: {
    file: 'python-3.12.10-embeddable-amd64.zip',
    sha256: '156c7eea90d58cd7e91a23f28a0056616b13e9f4cf4901b7b99b837b7848c6da',
  },
  arm64: {
    file: 'python-3.12.10-embeddable-arm64.zip',
    sha256: 'be74794984f650e6d2251fb9315d92295f7545cf23529169544457a4076102f6',
  },
};

const MAX_LOG_LINES = 240;

export interface PythonInstallEvent {
  stage?: string;
  message?: string;
  percent?: number;
  log?: string;
  error?: string;
}

export type PythonProgress = (event: PythonInstallEvent) => void;

export interface PythonInstallerDeps {
  rootDir: string;
  resourcesDir: string;
  supervisor: ProcessSupervisor;
  logDir?: string;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  now(): number;
  sleep(ms: number): Promise<void>;
  diskFree(dir: string): Promise<number>;
}

interface PersistedEnv {
  state: PythonEnvironmentStatus['state'];
  torchBackend?: PythonTorchBackend;
  pythonVersion?: string | null;
  packages?: string[];
  error?: string;
  log?: string[];
  requirementsHash?: string;
}

interface PersistedState {
  version: 1;
  gpu?: PythonGpuStatus;
  runtimeVersion?: string;
  envs?: Record<string, PersistedEnv>;
}

interface EnvMarker {
  engine: string;
  requirementsHash: string;
  torchBackend: PythonTorchBackend;
  pythonVersion: string;
  packages: string[];
  installedAt: number;
}

function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256');
  return new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file: string, value: unknown): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), 'utf8');
    try {
      fs.renameSync(temp, file);
    } catch (error) {
      fs.rmSync(temp, { force: true });
      if (!fs.existsSync(file)) throw error;
    }
  } catch {
    /* state is a convenience; never fail an install because it could not be written */
  }
}

function safeEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    'PYTHONHOME',
    'PYTHONPATH',
    'PYTHONSTARTUP',
    'VIRTUAL_ENV',
    'VIRTUAL_ENV_PROMPT',
    'PIP_INDEX_URL',
    'PIP_EXTRA_INDEX_URL',
    'PIP_FIND_LINKS',
    'PIP_REQUIRE_VIRTUALENV',
    'PIP_TARGET',
    'PIP_PREFIX',
  ]) {
    delete env[key];
  }
  env.PYTHONNOUSERSITE = '1';
  env.PIP_DISABLE_PIP_VERSION_CHECK = '1';
  env.PYTHONUNBUFFERED = '1';
  env.NO_COLOR = '1';
  return { ...env, ...extra };
}

const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

function stripAnsi(line: string): string {
  return line.replace(ANSI_PATTERN, '');
}

function packageNames(spec: ModelPythonSpec): string[] {
  return spec.packages.map((pkg) => pkg.split(/[<>=!~ ]/)[0]).filter(Boolean);
}

export class PythonInstaller {
  private readonly runtimeDir: string;
  private readonly runtimeBuild: { file: string; sha256: string };
  private readonly downloadsDir: string;
  private readonly wheelRoot: string;
  private readonly envRoot: string;
  private readonly statePath: string;
  private state: PersistedState;
  private gpu: PythonGpuStatus;
  private gpuChecked = false;
  private gpuTask: Promise<PythonGpuStatus> | null = null;
  private readonly logs = new Map<string, string[]>();

  constructor(private readonly deps: PythonInstallerDeps) {
    this.runtimeBuild = PYTHON_EMBEDDABLE_BUILDS[process.arch] ?? PYTHON_EMBEDDABLE_BUILDS.x64;
    this.runtimeDir = path.join(deps.rootDir, 'runtime', `${PRIVATE_PYTHON_VERSION}-${process.arch}`);
    this.downloadsDir = path.join(deps.rootDir, 'downloads');
    this.wheelRoot = path.join(deps.rootDir, 'wheel-cache');
    this.envRoot = path.join(deps.rootDir, 'envs');
    this.statePath = path.join(deps.rootDir, 'state.json');
    this.state = readJson<PersistedState>(this.statePath) ?? { version: 1 };
    this.gpu = this.state.gpu ?? { detected: false, supported: false, backend: 'cpu' };
    this.gpuChecked = Boolean(this.state.gpu);
    for (const [engine, env] of Object.entries(this.state.envs ?? {})) {
      if (env.log) this.logs.set(engine, env.log.slice(-MAX_LOG_LINES));
    }
    void this.refreshGpu().catch(() => undefined);
  }

  private get basePython(): string {
    return path.join(this.runtimeDir, process.platform === 'win32' ? 'python.exe' : 'bin/python3');
  }

  private envDir(engine: string): string {
    return path.join(this.envRoot, engine);
  }

  private envPython(engine: string): string {
    return path.join(this.envDir(engine), 'Scripts', 'python.exe');
  }

  private markerPath(engine: string): string {
    return path.join(this.envDir(engine), '.lowend-python.json');
  }

  private requirementsPath(relative: string): string {
    const root = path.resolve(this.deps.resourcesDir);
    const resolved = path.resolve(root, relative);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error(`Python requirements path escapes the resources folder: ${relative}`);
    }
    return resolved;
  }

  /**
   * Electron may bundle resources inside app.asar, which Python and pip cannot read.
   * Copy checked-in support files into the writable data root before executing them.
   */
  private async materialize(relative: string): Promise<{ path: string; sha256: string }> {
    const source = this.requirementsPath(relative);
    if (!fs.existsSync(source)) throw new Error(`Bundled Python support file is missing: ${relative}`);
    const content = fs.readFileSync(source);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const dir = path.join(this.deps.rootDir, 'support', sha256.slice(0, 16));
    const target = path.join(dir, path.basename(relative));
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(target) || (await sha256File(target)) !== sha256) {
      const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(temp, content);
      try {
        fs.renameSync(temp, target);
      } catch (error) {
        fs.rmSync(temp, { force: true });
        if (!fs.existsSync(target) || (await sha256File(target)) !== sha256) throw error;
      }
    }
    return { path: target, sha256 };
  }

  private persist(): void {
    this.state = {
      version: 1,
      gpu: this.gpu,
      runtimeVersion: PRIVATE_PYTHON_VERSION,
      envs: this.state.envs ?? {},
    };
    writeJsonAtomic(this.statePath, this.state);
  }

  private append(engine: string, line: string, onEvent?: PythonProgress): string[] {
    const clean = stripAnsi(line).trimEnd();
    if (!clean) return this.logs.get(engine) ?? [];
    const log = [...(this.logs.get(engine) ?? []), clean].slice(-MAX_LOG_LINES);
    this.logs.set(engine, log);
    const persisted = (this.state.envs ?? {})[engine];
    if (persisted) persisted.log = log;
    onEvent?.({ log: clean });
    return log;
  }

  private setState(engine: string, state: PythonEnvironmentStatus['state'], error?: string): void {
    const envs = (this.state.envs ??= {});
    envs[engine] = { ...(envs[engine] ?? {}), state, error };
    this.persist();
  }

  status(specs: ModelPythonSpec[] = []): PythonRuntimeStatus {
    const environments: PythonEnvironmentStatus[] = [];
    const known = new Set<string>();
    for (const spec of specs) {
      known.add(spec.engine);
      environments.push(this.statusFor(spec));
    }
    for (const engine of Object.keys(this.state.envs ?? {})) {
      if (known.has(engine)) continue;
      environments.push({
        engine,
        label: engine,
        state: this.state.envs?.[engine]?.state ?? 'absent',
        path: this.envDir(engine),
        pythonVersion: this.state.envs?.[engine]?.pythonVersion ?? null,
        torchBackend: this.state.envs?.[engine]?.torchBackend ?? null,
        packages: this.state.envs?.[engine]?.packages ?? [],
        error: this.state.envs?.[engine]?.error,
        log: this.logs.get(engine) ?? [],
      });
    }
    return {
      version: PRIVATE_PYTHON_VERSION,
      installed: fs.existsSync(this.basePython),
      runtimePath: this.runtimeDir,
      wheelCachePath: this.wheelRoot,
      gpu: this.gpu,
      environments,
    };
  }

  statusFor(spec: ModelPythonSpec): PythonEnvironmentStatus {
    const persisted = this.state.envs?.[spec.engine];
    const marker = readJson<EnvMarker>(this.markerPath(spec.engine));
    const pythonExists = fs.existsSync(this.envPython(spec.engine));
    let state: PythonEnvironmentStatus['state'] = 'absent';
    if (marker && pythonExists) state = 'ready';
    else if (persisted?.state === 'installing' || persisted?.state === 'repairing') state = 'failed';
    else if (persisted?.state === 'failed') state = 'failed';
    else if (persisted?.state === 'ready' && !pythonExists) state = 'absent';
    return {
      engine: spec.engine,
      label: spec.label ?? spec.engine,
      state,
      path: this.envDir(spec.engine),
      pythonVersion: marker?.pythonVersion ?? persisted?.pythonVersion ?? null,
      torchBackend: marker?.torchBackend ?? persisted?.torchBackend ?? null,
      packages: marker?.packages ?? persisted?.packages ?? [],
      error:
        state === 'failed' && persisted?.state === 'installing'
          ? 'The Python install was interrupted. Use â€œRepair environmentâ€ to rebuild it.'
          : persisted?.error,
      log: this.logs.get(spec.engine) ?? persisted?.log ?? [],
    };
  }

  /** Absolute venv interpreter for later engine starts through the supervisor. */
  executable(engine: string): string | null {
    const file = this.envPython(engine);
    return fs.existsSync(file) && isAbsoluteExecutable(file) ? file : null;
  }

  /**
   * Start a Python engine (Chatterbox and friends) from its isolated venv.
   * The interpreter path is absolute and the child is owned by ProcessSupervisor.
   */
  startEngine(
    engine: string,
    options: Omit<EngineStartOptions, 'id' | 'kind' | 'command' | 'spawn' | 'logDir'>,
  ): EngineHandle | null {
    const command = this.executable(engine);
    if (!command) return null;
    return this.deps.supervisor.start({
      ...options,
      id: `python-engine-${engine}`,
      kind: 'python',
      label: options.label ?? engine,
      command,
      env: { ...options.env, VIRTUAL_ENV: this.envDir(engine), PYTHONNOUSERSITE: '1' },
      cwd: options.cwd ?? this.envDir(engine),
      logName: `python-${engine}`,
      logDir: this.deps.logDir,
    });
  }

  refreshGpu(): Promise<PythonGpuStatus> {
    if (this.gpuChecked) return Promise.resolve(this.gpu);
    if (this.gpuTask) return this.gpuTask;
    this.gpuTask = this.detectGpu().finally(() => {
      this.gpuTask = null;
      this.gpuChecked = true;
    });
    return this.gpuTask;
  }

  private async detectGpu(): Promise<PythonGpuStatus> {
    try {
      const result = await this.runNvidiaSmi();
      if (!result) {
        this.gpu = { detected: false, supported: false, backend: 'cpu' };
      } else {
        const supported =
          (result.computeCapability !== undefined && result.computeCapability >= 7) ||
          (result.computeCapability === undefined &&
            (result.memoryMb ?? 0) >= 6144 &&
            /RTX|Tesla|Quadro/i.test(result.name ?? ''));
        this.gpu = { ...result, detected: true, supported, backend: supported ? 'cu124' : 'cpu' };
      }
    } catch {
      this.gpu = { detected: false, supported: false, backend: 'cpu' };
    }
    this.persist();
    return this.gpu;
  }

  private async runNvidiaSmi(): Promise<Omit<PythonGpuStatus, 'detected' | 'supported' | 'backend'> | null> {
    const candidates = [
      process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'nvidia-smi.exe') : null,
      process.env.ProgramFiles
        ? path.join(process.env.ProgramFiles, 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')
        : null,
    ].filter((value): value is string => Boolean(value) && fs.existsSync(value as string));
    for (const command of candidates) {
      const query = await this.run(
        command,
        ['--query-gpu=name,driver_version,memory.total,compute_cap', '--format=csv,noheader'],
        undefined,
        undefined,
        'gpu-detect',
        undefined,
        undefined,
        5000,
      );
      if (query.code === 0 && query.stdout.trim()) {
        const [name, driver, memory, capability] = query.stdout.trim().split(',').map((part) => part.trim());
        return {
          name,
          driver,
          memoryMb: Number.parseInt(memory ?? '', 10) || undefined,
          computeCapability: capability ? Number.parseFloat(capability) : undefined,
        };
      }
      const fallback = await this.run(
        command,
        ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader'],
        undefined,
        undefined,
        'gpu-detect',
        undefined,
        undefined,
        5000,
      );
      if (fallback.code === 0 && fallback.stdout.trim()) {
        const [name, driver, memory] = fallback.stdout.trim().split(',').map((part) => part.trim());
        return {
          name,
          driver,
          memoryMb: Number.parseInt(memory ?? '', 10) || undefined,
        };
      }
    }
    return null;
  }

  async install(spec: ModelPythonSpec, signal: AbortSignal, onEvent?: PythonProgress): Promise<{ ok: boolean; error?: string }> {
    return this.runInstall(spec, signal, onEvent, false);
  }

  async repair(spec: ModelPythonSpec, signal: AbortSignal, onEvent?: PythonProgress): Promise<{ ok: boolean; error?: string }> {
    onEvent?.({ stage: 'Repairing environment', message: 'Removing the private environment and rebuilding it.' });
    this.setState(spec.engine, 'repairing');
    const dir = this.envDir(spec.engine);
    fs.rmSync(dir, { recursive: true, force: true });
    return this.runInstall(spec, signal, onEvent, true);
  }

  private async runInstall(
    spec: ModelPythonSpec,
    signal: AbortSignal,
    onEvent: PythonProgress | undefined,
    force: boolean,
  ): Promise<{ ok: boolean; error?: string }> {
    const label = spec.label ?? spec.engine;
    const emit = (stage: string, message?: string, percent?: number) =>
      onEvent?.({ stage, message, percent });
    try {
      this.setState(spec.engine, force ? 'repairing' : 'installing');
      emit('Checking permissions', 'Confirming pip will not run with elevated rights.');
      await this.assertNotElevated(signal);
      emit('Checking Python runtime', `Preparing a private Python ${PRIVATE_PYTHON_VERSION} runtime for ${label}.`);
      await this.ensureRuntime(signal, onEvent);

      const gpu = await this.refreshGpu();
      const backend: PythonTorchBackend = gpu.supported && spec.requirements.cu124 ? 'cu124' : 'cpu';
      emit(
        'Selecting PyTorch build',
        gpu.supported
          ? `NVIDIA ${gpu.name ?? 'GPU'} detected (compute ${gpu.computeCapability ?? '?'}); using ${backend}.`
          : 'No supported NVIDIA GPU detected; using the CPU PyTorch build.',
      );

      const relative = backend === 'cu124' ? spec.requirements.cu124 : spec.requirements.cpu;
      if (!relative) throw new Error(`No ${backend} requirements file is configured for ${label}.`);
      const materialized = await this.materialize(relative);
      const requirements = materialized.path;
      const requirementsHash = materialized.sha256;
      const envDir = this.envDir(spec.engine);
      const python = this.envPython(spec.engine);
      const marker = readJson<EnvMarker>(this.markerPath(spec.engine));
      if (!force && marker && marker.requirementsHash === requirementsHash && marker.torchBackend === backend && fs.existsSync(python)) {
        this.setState(spec.engine, 'ready');
        emit('Ready', `${label} environment is already installed.`, 100);
        return { ok: true };
      }

      if (!fs.existsSync(python)) {
        emit('Creating virtual environment', `Creating an isolated environment for ${label}.`);
        const created = await this.run(
          this.basePython,
          ['-m', 'virtualenv', envDir, '--no-download', '--no-periodic-update', '--no-vcs-ignore'],
          this.runtimeDir,
          safeEnv({ PIP_CACHE_DIR: path.join(this.deps.rootDir, 'cache', 'pip') }),
          `python-${spec.engine}-venv`,
          signal,
        );
        if (created.code !== 0) throw new Error(this.commandError('virtualenv', created));
      }

      const wheels = path.join(this.wheelRoot, spec.engine);
      fs.mkdirSync(wheels, { recursive: true });
      const pipEnv = safeEnv({
        PIP_CACHE_DIR: path.join(this.deps.rootDir, 'cache', 'pip'),
        VIRTUAL_ENV: envDir,
      });
      emit('Checking offline wheel cache', `Looking for ${label} wheels in the local cache.`);
      const offline = await this.run(
        python,
        ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--no-warn-script-location', '--require-hashes', '--no-index', '--find-links', wheels, '-r', requirements],
        envDir,
        pipEnv,
        `python-${spec.engine}`,
        signal,
        onEvent,
      );

      if (offline.code !== 0) {
        emit('Downloading wheel cache', `Offline cache is incomplete; downloading pinned wheels for ${label}.`);
        const download = await this.run(
          python,
          ['-m', 'pip', 'download', '--disable-pip-version-check', '--no-input', '--require-hashes', '--only-binary=:all:', '--prefer-binary', '--dest', wheels, '-r', requirements],
          envDir,
          pipEnv,
          `python-${spec.engine}`,
          signal,
          onEvent,
          30 * 60 * 1000,
        );
        if (download.code !== 0) throw new Error(this.commandError('pip download', download));
        emit('Installing pinned packages', `Installing ${label} from the verified offline cache.`);
        const installed = await this.run(
          python,
          ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--no-warn-script-location', '--require-hashes', '--no-index', '--find-links', wheels, '-r', requirements],
          envDir,
          pipEnv,
          `python-${spec.engine}`,
          signal,
          onEvent,
        );
        if (installed.code !== 0) throw new Error(this.commandError('pip install', installed));
      }

      emit('Reading versions', `Checking the installed ${label} runtime.`);
      const versionResult = await this.run(
        python,
        ['-c', 'import sys; print(sys.version.split()[0])'],
        envDir,
        pipEnv,
        `python-${spec.engine}`,
        signal,
      );
      if (versionResult.code !== 0) throw new Error(this.commandError('python --version', versionResult));
      const pythonVersion = versionResult.stdout.trim() || PRIVATE_PYTHON_VERSION;

      const listResult = await this.run(
        python,
        ['-m', 'pip', 'list', '--format=json', '--disable-pip-version-check'],
        envDir,
        pipEnv,
        `python-${spec.engine}`,
        signal,
      );
      const installedPackages: Array<{ name: string; version: string }> =
        listResult.code === 0 ? JSON.parse(listResult.stdout || '[]') : [];
      const wanted = new Set(packageNames(spec).map((name) => name.toLowerCase()));
      const packages = installedPackages
        .filter((pkg) => wanted.has(pkg.name.toLowerCase()))
        .map((pkg) => `${pkg.name} ${pkg.version}`);

      const markerValue: EnvMarker = {
        engine: spec.engine,
        requirementsHash,
        torchBackend: backend,
        pythonVersion,
        packages,
        installedAt: this.deps.now(),
      };
      writeJsonAtomic(this.markerPath(spec.engine), markerValue);
      this.setState(spec.engine, 'ready');
      const envs = (this.state.envs ??= {});
      envs[spec.engine] = {
        state: 'ready',
        torchBackend: backend,
        pythonVersion,
        packages,
        requirementsHash,
        log: this.logs.get(spec.engine) ?? [],
      };
      this.persist();
      emit('Ready', `${label} Python environment is ready (Python ${pythonVersion}, ${backend}).`, 100);
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setState(spec.engine, signal.aborted ? 'canceled' : 'failed', message);
      const envs = (this.state.envs ??= {});
      envs[spec.engine] = {
        ...(envs[spec.engine] ?? {}),
        state: signal.aborted ? 'canceled' : 'failed',
        error: message,
        log: this.logs.get(spec.engine) ?? [],
      };
      this.persist();
      onEvent?.({ stage: 'Failed', message, error: message });
      return { ok: false, error: message };
    }
  }

  private async assertNotElevated(signal: AbortSignal): Promise<void> {
    if (process.platform !== 'win32') {
      if (typeof process.getuid === 'function' && process.getuid() === 0) {
        throw new Error('Python packages are never installed as root. Restart the app as a normal user.');
      }
      return;
    }
    const net = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'net.exe');
    if (!fs.existsSync(net)) return;
    const result = await this.run(net, ['session'], undefined, safeEnv(), 'python-elevation', signal, undefined, 5000);
    if (result.code === 0) {
      throw new Error(
        'Python packages are never installed with elevated rights. Restart the app normally (without “Run as administrator”) and retry.',
      );
    }
  }

  private commandError(name: string, result: { code: number; stderr: string; stdout: string }): string {
    const detail = (result.stderr || result.stdout).trim().split(/\r?\n/).slice(-4).join(' ');
    return `${name} failed with exit code ${result.code}${detail ? `: ${detail}` : '.'}`;
  }

  private async ensureRuntime(signal: AbortSignal, onEvent?: PythonProgress): Promise<void> {
    const exists = fs.existsSync(this.basePython);
    const pth = fs.existsSync(this.runtimeDir)
      ? fs.readdirSync(this.runtimeDir).find((name) => name.endsWith('._pth'))
      : undefined;
    if (exists && pth) {
      const text = fs.readFileSync(path.join(this.runtimeDir, pth), 'utf8');
      if (/^\s*import site\s*$/m.test(text)) {
        onEvent?.({ stage: 'Python runtime ready', message: `Using private Python ${PRIVATE_PYTHON_VERSION}.` });
        return;
      }
    }

    const archive = path.join(this.downloadsDir, this.runtimeBuild.file);
    fs.mkdirSync(this.downloadsDir, { recursive: true });
    if (fs.existsSync(archive)) {
      const hash = await sha256File(archive);
      if (hash !== this.runtimeBuild.sha256) fs.rmSync(archive, { force: true });
    }
    if (!fs.existsSync(archive)) {
      onEvent?.({ stage: 'Downloading private Python', message: `Downloading Python ${PRIVATE_PYTHON_VERSION} from python.org.` });
      const file = {
        filename: this.runtimeBuild.file,
        url: `https://www.python.org/ftp/python/${PRIVATE_PYTHON_VERSION}/${this.runtimeBuild.file}`,
        sha256: this.runtimeBuild.sha256,
        sha256Trust: 'official' as const,
      };
      const synthetic = makeProgress('python-runtime', [file]);
      const hooks: DownloadHooks = {
        fetch: this.deps.fetch,
        now: this.deps.now,
        sleep: this.deps.sleep,
        diskFree: this.deps.diskFree,
        onProgress: (progress: ModelProgress) => {
          onEvent?.({
            stage: 'Downloading private Python',
            message: `Python ${PRIVATE_PYTHON_VERSION}: ${progress.percent}%`,
            percent: progress.percent,
          });
        },
      };
      await downloadFile(file, {
        id: 'python-runtime',
        files: [file],
        targetDir: () => this.downloadsDir,
        signal,
        hooks,
      }, synthetic);
    }

    onEvent?.({ stage: 'Extracting private Python', message: 'Unpacking the official embeddable runtime.' });
    fs.rmSync(this.runtimeDir, { recursive: true, force: true });
    fs.mkdirSync(this.runtimeDir, { recursive: true });
    const extracted = await extractArchive(archive, this.runtimeDir, {
      supervisor: this.deps.supervisor,
      logDir: this.deps.logDir,
    });
    if (!extracted.ok) throw new Error(extracted.error ?? 'Could not extract the Python runtime.');
    if (!fs.existsSync(this.basePython)) throw new Error('The extracted Python runtime is missing python.exe.');

    const pthFile = fs.readdirSync(this.runtimeDir).find((name) => name.endsWith('._pth'));
    if (!pthFile) throw new Error('The embedded Python runtime has no ._pth file.');
    const pthPath = path.join(this.runtimeDir, pthFile);
    const lines = fs
      .readFileSync(pthPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() && !/^\s*#?\s*import\s+site\s*$/.test(line));
    if (!lines.some((line) => /^Lib[\\/]site-packages$/i.test(line.trim()))) lines.push('Lib\\site-packages');
    lines.push('import site');
    fs.writeFileSync(pthPath, `${lines.join('\n')}\n`, 'utf8');

    const pipCheck = await this.run(this.basePython, ['-m', 'pip', '--version'], this.runtimeDir, safeEnv(), 'python-bootstrap', signal);
    if (pipCheck.code !== 0) {
      const getPip = await this.materialize('get-pip.py');
      if (getPip.sha256 !== GET_PIP_SHA256) throw new Error('The bundled get-pip.py failed its SHA-256 check.');
      onEvent?.({ stage: 'Bootstrapping pip', message: 'Installing the pinned pip bootstrap into the private runtime.' });
      const boot = await this.run(
        this.basePython,
        [getPip.path, '--no-input', '--no-warn-script-location'],
        this.runtimeDir,
        safeEnv({ PIP_CACHE_DIR: path.join(this.deps.rootDir, 'cache', 'pip') }),
        'python-bootstrap',
        signal,
        onEvent,
        10 * 60 * 1000,
      );
      if (boot.code !== 0) throw new Error(this.commandError('get-pip.py', boot));
    }

    const bootstrap = await this.materialize('bootstrap-requirements.txt');
    const bootstrapWheels = path.join(this.wheelRoot, 'bootstrap');
    fs.mkdirSync(bootstrapWheels, { recursive: true });
    const bootstrapEnv = safeEnv({ PIP_CACHE_DIR: path.join(this.deps.rootDir, 'cache', 'pip') });
    const installBootstrap = (offline: boolean) =>
      this.run(
        this.basePython,
        [
          '-m',
          'pip',
          'install',
          '--disable-pip-version-check',
          '--no-input',
          '--no-warn-script-location',
          '--require-hashes',
          ...(offline ? ['--no-index', '--find-links', bootstrapWheels] : []),
          '-r',
          bootstrap.path,
        ],
        this.runtimeDir,
        bootstrapEnv,
        'python-bootstrap',
        signal,
        onEvent,
        10 * 60 * 1000,
      );
    onEvent?.({ stage: 'Preparing virtualenv', message: 'Installing the pinned virtualenv bootstrap.' });
    let venvInstall = await installBootstrap(true);
    if (venvInstall.code !== 0) {
      onEvent?.({ stage: 'Caching virtualenv', message: 'Downloading the pinned virtualenv wheels into the offline cache.' });
      const cache = await this.run(
        this.basePython,
        ['-m', 'pip', 'download', '--disable-pip-version-check', '--no-input', '--require-hashes', '--only-binary=:all:', '--prefer-binary', '--dest', bootstrapWheels, '-r', bootstrap.path],
        this.runtimeDir,
        bootstrapEnv,
        'python-bootstrap',
        signal,
        onEvent,
        10 * 60 * 1000,
      );
      if (cache.code !== 0) throw new Error(this.commandError('virtualenv download', cache));
      venvInstall = await installBootstrap(true);
    }
    if (venvInstall.code !== 0) throw new Error(this.commandError('virtualenv bootstrap', venvInstall));

    const version = await this.run(
      this.basePython,
      ['-c', 'import sys; print(sys.version.split()[0])'],
      this.runtimeDir,
      safeEnv(),
      'python-bootstrap',
      signal,
    );
    if (version.code !== 0 || version.stdout.trim() !== PRIVATE_PYTHON_VERSION) {
      throw new Error(`The private runtime reported Python ${version.stdout.trim() || 'unknown'}, expected ${PRIVATE_PYTHON_VERSION}.`);
    }
    this.state.runtimeVersion = PRIVATE_PYTHON_VERSION;
    this.persist();
    onEvent?.({ stage: 'Python runtime ready', message: `Private Python ${PRIVATE_PYTHON_VERSION} is ready.` });
  }

  private run(
    command: string,
    args: string[],
    cwd: string | undefined,
    env: NodeJS.ProcessEnv | undefined,
    logName: string,
    signal?: AbortSignal,
    onEvent?: PythonProgress,
    timeoutMs = 30 * 60 * 1000,
  ): Promise<{ code: number; stdout: string; stderr: string }> {
    if (!isAbsoluteExecutable(command) || !fs.existsSync(command)) {
      return Promise.reject(new Error(`Refusing to run a non-absolute or missing executable: ${command}`));
    }
    if (signal?.aborted) return Promise.reject(new DOMException('Install canceled', 'AbortError'));
    const logKey = logName.startsWith('python-') ? logName.slice('python-'.length) : logName;
    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      let timer: NodeJS.Timeout | null = null;
      let offAbort: (() => void) | null = null;
      let handle: ReturnType<ProcessSupervisor['start']> | null = null;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        offAbort?.();
        fn();
      };
      const fail = (error: Error) => finish(() => reject(error));
      try {
        handle = this.deps.supervisor.start({
          id: `${logName}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'python',
          label: logName,
          transient: true,
          logName,
          command,
          args,
          cwd,
          env,
          restart: { enabled: false },
          stop: { timeoutMs: 5000 },
          onChild: (child) => {
            child.stdout?.setEncoding('utf8');
            child.stderr?.setEncoding('utf8');
            child.stdout?.on('data', (chunk: string) => {
              stdout = (stdout + chunk).slice(-512 * 1024);
              for (const line of chunk.split(/\r?\n/)) if (line.trim()) this.append(logKey, line, onEvent);
            });
            child.stderr?.on('data', (chunk: string) => {
              stderr = (stderr + chunk).slice(-512 * 1024);
              for (const line of chunk.split(/\r?\n/)) if (line.trim()) this.append(logKey, line, onEvent);
            });
            child.once('error', (error) => fail(error instanceof Error ? error : new Error(String(error))));
            child.once('close', (code) => finish(() => resolve({ code: code ?? 1, stdout, stderr })));
          },
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      if (!handle?.status().running) {
        fail(new Error(handle?.status().lastError ?? `${logName} did not start.`));
        return;
      }
      if (signal) {
        const onAbort = () => {
          void handle?.stop();
          fail(new DOMException('Install canceled', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        offAbort = () => signal.removeEventListener('abort', onAbort);
      }
      timer = setTimeout(() => {
        void handle?.stop();
        fail(new Error(`${logName} timed out after ${Math.round(timeoutMs / 60000)} minutes.`));
      }, timeoutMs);
      timer.unref?.();
    });
  }
}


