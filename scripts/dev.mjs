// Development runner: starts Vite, bundles the Electron code, then launches
// Electron pointed at the dev server. Closing the window ends the whole run.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electronPath from 'electron';

const server = await createServer();
await server.listen();
const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5173/';
server.printUrls();

const build = spawn(process.execPath, ['scripts/build-electron.mjs'], { stdio: 'inherit' });
await new Promise((resolve, reject) => {
  build.on('exit', (code) => (code === 0 ? resolve(undefined) : reject(new Error('electron bundle failed'))));
});

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url, NODE_ENV: 'development' },
});

child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
