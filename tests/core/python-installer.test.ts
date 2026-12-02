import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PythonInstaller, PYTHON_EMBEDDABLE_BUILDS } from '../../src/core/python/installer';
import type { ModelPythonSpec } from '../../src/shared/models';
import type { ProcessSupervisor } from '../../src/core/process/supervisor';

const spec: ModelPythonSpec = {
  engine: 'chatterbox',
  label: 'Chatterbox voices',
  requirements: {
    cpu: 'chatterbox/requirements-cpu.txt',
    cu124: 'chatterbox/requirements-cu124.txt',
  },
  packages: ['chatterbox-tts==0.1.7', 'torch', 'torchaudio'],
};

const tempDirs: string[] = [];

function makeInstaller() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-python-'));
  tempDirs.push(rootDir);
  const supervisor = {
    start: vi.fn(() => ({
      status: () => ({ running: false, lastError: 'fake supervisor' }),
      stop: vi.fn(async () => undefined),
    })),
  } as unknown as ProcessSupervisor;
  const installer = new PythonInstaller({
    rootDir,
    resourcesDir: path.resolve('resources', 'python'),
    supervisor,
    fetch: async () => new Response('', { status: 404 }),
    now: () => Date.now(),
    sleep: async () => undefined,
    diskFree: async () => Number.MAX_SAFE_INTEGER,
  });
  return { installer, rootDir, supervisor };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('private Python installer', () => {
  it('pins the official Python 3.12.10 embeddable builds to python.org', () => {
    for (const build of Object.values(PYTHON_EMBEDDABLE_BUILDS)) {
      expect(build.file).toMatch(/^python-3\.12\.10-embeddable-/);
      expect(build.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(PYTHON_EMBEDDABLE_BUILDS.x64.file).toBe('python-3.12.10-embeddable-amd64.zip');
    expect(PYTHON_EMBEDDABLE_BUILDS.x64.sha256).toBe(
      '156c7eea90d58cd7e91a23f28a0056616b13e9f4cf4901b7b99b837b7848c6da',
    );
  });

  it('ships hash-pinned CPU and CUDA Chatterbox requirements', () => {
    for (const file of ['resources/python/chatterbox/requirements-cpu.txt', 'resources/python/chatterbox/requirements-cu124.txt']) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).toContain('--hash=sha256:');
      expect(text).toContain('chatterbox-tts==0.1.7');
      expect(text).toContain('torch==2.6.0');
    }
    expect(fs.readFileSync('resources/python/chatterbox/requirements-cpu.txt', 'utf8')).toContain(
      'https://download.pytorch.org/whl/cpu',
    );
    expect(fs.readFileSync('resources/python/chatterbox/requirements-cu124.txt', 'utf8')).toContain(
      'https://download.pytorch.org/whl/cu124',
    );
  });

  it('reports a ready per-engine environment from its marker', () => {
    const { installer, rootDir } = makeInstaller();
    const env = path.join(rootDir, 'envs', spec.engine);
    fs.mkdirSync(path.join(env, 'Scripts'), { recursive: true });
    fs.writeFileSync(path.join(env, 'Scripts', 'python.exe'), '');
    fs.writeFileSync(
      path.join(env, '.lowend-python.json'),
      JSON.stringify({
        engine: spec.engine,
        requirementsHash: 'a'.repeat(64),
        torchBackend: 'cpu',
        pythonVersion: '3.12.10',
        packages: ['torch 2.6.0'],
        installedAt: 1,
      }),
    );
    const status = installer.statusFor(spec);
    expect(status.state).toBe('ready');
    expect(status.pythonVersion).toBe('3.12.10');
    expect(status.torchBackend).toBe('cpu');
    expect(installer.executable(spec.engine)).toBe(path.join(env, 'Scripts', 'python.exe'));
  });

  it('marks an interrupted install as repairable instead of pretending it is ready', () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-python-'));
    tempDirs.push(rootDir);
    fs.writeFileSync(
      path.join(rootDir, 'state.json'),
      JSON.stringify({ version: 1, envs: { [spec.engine]: { state: 'installing' } } }),
    );
    const second = new PythonInstaller({
      rootDir,
      resourcesDir: path.resolve('resources', 'python'),
      supervisor: {
        start: vi.fn(() => ({
          status: () => ({ running: false, lastError: 'fake' }),
          stop: vi.fn(async () => undefined),
        })),
      } as unknown as ProcessSupervisor,
      fetch: async () => new Response('', { status: 404 }),
      now: () => Date.now(),
      sleep: async () => undefined,
      diskFree: async () => Number.MAX_SAFE_INTEGER,
    });
    const status = second.statusFor(spec);
    expect(status.state).toBe('failed');
    expect(status.error).toContain('Repair environment');
  });

  it('starts engines through ProcessSupervisor with an absolute venv interpreter', () => {
    const { installer, rootDir, supervisor } = makeInstaller();
    const env = path.join(rootDir, 'envs', spec.engine);
    fs.mkdirSync(path.join(env, 'Scripts'), { recursive: true });
    const python = path.join(env, 'Scripts', 'python.exe');
    fs.writeFileSync(python, '');
    const handle = installer.startEngine(spec.engine, {
      args: ['-m', 'chatterbox', '--port', '8181'],
      label: 'Chatterbox',
    });
    expect(handle).not.toBeNull();
    expect(supervisor.start).toHaveBeenCalledWith(
      expect.objectContaining({
        command: python,
        kind: 'python',
        args: ['-m', 'chatterbox', '--port', '8181'],
      }),
    );
  });
});
