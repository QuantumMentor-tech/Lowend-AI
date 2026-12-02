import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PythonInstaller } from '../../src/core/python/installer';
import { ProcessSupervisor } from '../../src/core/process/supervisor';
import type { ModelPythonSpec } from '../../src/shared/models';

const enabled = process.env.LOWEND_PYTHON_INTEGRATION === '1';

describe.skipIf(!enabled)('private Python runtime integration', () => {
  it(
    'downloads, verifies, bootstraps and installs a hash-pinned package into an isolated venv',
    async () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-python-integration-'));
      const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-python-resources-'));
      try {
        for (const file of ['get-pip.py', 'bootstrap-requirements.txt']) {
          fs.copyFileSync(path.join('resources', 'python', file), path.join(resources, file));
        }
        fs.mkdirSync(path.join(resources, 'test'), { recursive: true });
        fs.writeFileSync(
          path.join(resources, 'test', 'requirements.txt'),
          'six==1.17.0 \\\n    --hash=sha256:4721f391ed90541fddacab5acf947aa0d3dc7d27b2e1e8eda2be8970586c3274 \\\n    --hash=sha256:ff70335d468e7eb6ec65b95b99d3a2836546063f63acc5171de367e834932a81\n',
        );
        const spec: ModelPythonSpec = {
          engine: 'integration',
          label: 'Integration',
          requirements: { cpu: 'test/requirements.txt' },
          packages: ['six==1.17.0'],
        };
        const installer = new PythonInstaller({
          rootDir: root,
          resourcesDir: resources,
          supervisor: new ProcessSupervisor({ logDir: path.join(root, 'logs') }),
          logDir: path.join(root, 'logs'),
          fetch: (url, init) => fetch(url, init ? { ...init, signal: undefined } : init),
          now: Date.now,
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          diskFree: async (dir) => {
            const stat = await fs.promises.statfs(dir);
            return Number(stat.bavail) * Number(stat.bsize);
          },
        });
        const result = await installer.install(spec, new AbortController().signal);
        expect(result.ok, result.error).toBe(true);
        const status = installer.statusFor(spec);
        expect(status.state).toBe('ready');
        expect(status.pythonVersion).toBe('3.12.10');
        expect(status.packages.join(' ')).toContain('six');
        expect(fs.existsSync(path.join(status.path, 'Scripts', 'python.exe'))).toBe(true);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(resources, { recursive: true, force: true });
      }
    },
    10 * 60 * 1000,
  );
});
