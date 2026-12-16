import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = fileURLToPath(new URL('../website/', import.meta.url));
const releaseRoot = fileURLToPath(new URL('../release/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};
const downloadPath = '/local-download/lowend-ai-video-setup.exe';
const installerPattern = /^Lowend AI Video-(\d+\.\d+\.\d+)-setup\.exe$/i;
const stagedInstallerPattern = /^\/downloads\/(lowend-ai-video-\d+\.\d+\.\d+-setup\.exe)$/;

async function availableInstaller() {
  const files = await readdir(releaseRoot, { withFileTypes: true }).catch(() => []);
  return files
    .filter((file) => file.isFile() && installerPattern.test(file.name))
    .map((file) => file.name)
    .sort((left, right) => right.localeCompare(left, 'en', { numeric: true }))[0];
}

async function sendInstaller(request, response, file, name) {
  response.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Content-Length': (await stat(file)).size,
  });
  if (request.method === 'HEAD') response.end();
  else {
    const stream = createReadStream(file);
    response.on('close', () => stream.destroy());
    stream.on('error', () => response.destroy());
    stream.pipe(response);
  }
}

const server = createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  try {
    const { pathname } = new URL(request.url, 'http://127.0.0.1');
    if (pathname === '/js/release.js') {
      const config = await readFile(join(siteRoot, 'js', 'release.js'), 'utf8');
      const installer = /\bdownloadUrl:\s*(['"])\1/.test(config) ? await availableInstaller() : null;
      const body = installer
        ? `window.lowendRelease = Object.freeze(${JSON.stringify({
            downloadUrl: downloadPath,
            version: installer.match(installerPattern)[1],
            description: 'Local preview only. This installer has not been verified for public distribution.',
            previewOnly: true,
          })});`
        : config;
      response.writeHead(200, { 'Content-Type': types['.js'] });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }

    if (pathname === downloadPath) {
      const installer = await availableInstaller();
      if (!installer) {
        response.writeHead(404).end('No local installer');
        return;
      }
      await sendInstaller(request, response, join(releaseRoot, installer), installer);
      return;
    }

    const staged = pathname.match(stagedInstallerPattern);
    if (staged) {
      await sendInstaller(request, response, join(siteRoot, 'downloads', staged[1]), staged[1]);
      return;
    }

    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!/^[a-z-]+\.html$/i.test(relative) && !/^(assets|css|js)\/[a-z0-9-]+\.[a-z0-9]+$/i.test(relative)) {
      response.writeHead(404).end('Not found');
      return;
    }
    const contentType = types[extname(relative)];
    if (!contentType) {
      response.writeHead(404).end('Not found');
      return;
    }
    const bytes = await readFile(join(siteRoot, relative));
    response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': bytes.length });
    response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch {
    if (!response.headersSent) response.writeHead(404).end('Not found');
    else response.destroy();
  }
});

const port = Number(process.argv[2] ?? 4177);
server.listen(port, '127.0.0.1', () => {
  console.info(`Lowend AI Video website: http://127.0.0.1:${server.address().port}`);
});
