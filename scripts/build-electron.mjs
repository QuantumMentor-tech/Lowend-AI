// Bundles the Electron main process, the sandboxed preload and the job worker
// into dist-electron/ as CommonJS. esbuild keeps the output dependency-free,
// so Electron can run the files without a node_modules tree at runtime.
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'info',
  sourcemap: false,
};

await mkdir('dist-electron', { recursive: true });

await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.cjs' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.cjs' });
await build({ ...common, entryPoints: ['electron/worker/job-worker.ts'], outfile: 'dist-electron/worker.cjs' });
