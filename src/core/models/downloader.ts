import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type {
  CatalogFile,
  DownloadStatus,
  FileProgress,
  HeadResult,
  ModelProgress,
} from '../../shared/models';

export interface FetchLike {
  (url: string, init?: RequestInit): Promise<Response>;
}

export interface DownloadHooks {
  fetch: FetchLike;
  now(): number;
  sleep(ms: number): Promise<void>;
  diskFree(dir: string): Promise<number>;
  onProgress(progress: ModelProgress): void;
}

export interface DownloadOptions {
  id: string;
  files: CatalogFile[];
  targetDir(file: CatalogFile): string;
  token?: string;
  signal: AbortSignal;
  pause?: () => Promise<void>;
  hooks: DownloadHooks;
}

const RETRY_ATTEMPTS = 3;
const RETRY_BASE_MS = 800;

function emptyFileProgress(file: CatalogFile): FileProgress {
  return {
    filename: file.filename,
    status: 'queued',
    bytes: 0,
    total: 0,
    percent: 0,
    speedBps: null,
    etaSec: null,
  };
}

export function makeProgress(id: string, files: CatalogFile[]): ModelProgress {
  const fileProgress = files.map(emptyFileProgress);
  return mergeProgress({ id, status: 'queued', files: fileProgress, bytes: 0, total: 0, percent: 0, speedBps: null, etaSec: null });
}

export function mergeProgress(progress: ModelProgress): ModelProgress {
  const bytes = progress.files.reduce((sum, file) => sum + file.bytes, 0);
  const total = progress.files.reduce((sum, file) => sum + file.total, 0);
  progress.bytes = bytes;
  progress.total = total;
  progress.percent = total > 0 ? Math.min(100, Math.round((bytes / total) * 100)) : 0;
  progress.speedBps = progress.files.reduce((sum, file) => sum + (file.speedBps ?? 0), 0) || null;
  const speed = progress.speedBps;
  progress.etaSec = speed && speed > 0 && total > bytes ? Math.ceil((total - bytes) / speed) : null;
  return progress;
}

function hfHeaders(url: string, token?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (token && /^https:\/\/huggingface\.co\//i.test(url)) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** HEAD-check a URL and classify the failure in user-facing terms. */
export async function checkUrl(url: string, fetch: FetchLike, token?: string): Promise<HeadResult> {
  try {
    const response = await fetch(url, { method: 'HEAD', headers: hfHeaders(url, token), redirect: 'follow' });
    const length = Number(response.headers?.get?.('content-length') ?? 0);
    if (response.status === 200) {
      return {
        ok: true,
        status: 200,
        contentLength: Number.isFinite(length) && length > 0 ? length : undefined,
        finalUrl: response.url || url,
      };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: response.status,
        failure: 'token',
        message:
          'This file needs a free Hugging Face token and/or acceptance of the model terms on the model page. Add the token in Settings, then retry.',
      };
    }
    if (response.status === 404 || response.status === 410) {
      return {
        ok: false,
        status: response.status,
        failure: 'moved',
        message: 'This link is no longer available (404). The file may have moved — use “Report broken link”.',
      };
    }
    return { ok: false, status: response.status, failure: 'http', message: `Server returned HTTP ${response.status}.` };
  } catch {
    return {
      ok: false,
      failure: 'offline',
      message: 'No internet connection or the host is unreachable. Check your connection and retry.',
    };
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || /aborted/i.test(error.message));
}

async function waitForPause(pause: (() => Promise<void>) | undefined, signal: AbortSignal): Promise<void> {
  if (!pause) return;
  await pause();
  if (signal.aborted) throw new DOMException('Download canceled', 'AbortError');
}

function readBody(response: Response): ReadableStream<Uint8Array> | null {
  const body = response.body as ReadableStream<Uint8Array> | null | undefined;
  return body ?? null;
}

/** Download one file with Range resume, progress, retries and checksum verification. */
export async function downloadFile(file: CatalogFile, options: DownloadOptions, progress: ModelProgress): Promise<void> {
  const entry = progress.files.find((f) => f.filename === file.filename);
  if (!entry) throw new Error(`missing progress entry for ${file.filename}`);
  const dir = options.targetDir(file);
  fs.mkdirSync(dir, { recursive: true });
  const finalPath = path.join(dir, file.filename);
  const partPath = finalPath + '.part';

  if (file.shared && fs.existsSync(finalPath)) {
    entry.status = 'installed';
    entry.bytes = fs.statSync(finalPath).size;
    entry.total = entry.bytes;
    entry.percent = 100;
    options.hooks.onProgress(mergeProgress(progress));
    return;
  }

  if (fs.existsSync(finalPath)) {
    if (file.sha256) {
      const valid = await verifyChecksum(finalPath, file.sha256);
      if (valid) {
        entry.status = 'installed';
        entry.bytes = fs.statSync(finalPath).size;
        entry.total = entry.bytes;
        entry.percent = 100;
        options.hooks.onProgress(mergeProgress(progress));
        return;
      }
      if (file.sha256Trust === 'third_party') {
        entry.warning =
          'Checksum mismatch (third-party hash). Keeping the file; please verify it yourself.';
        entry.status = 'installed';
        entry.bytes = fs.statSync(finalPath).size;
        entry.total = entry.bytes;
        entry.percent = 100;
        options.hooks.onProgress(mergeProgress(progress));
        return;
      }
      fs.rmSync(finalPath, { force: true });
    } else {
      const head = await checkUrl(file.url, options.hooks.fetch, options.token);
      const size = fs.statSync(finalPath).size;
      if (head.contentLength && head.contentLength !== size) {
        fs.rmSync(finalPath, { force: true });
      } else {
        entry.total = head.contentLength ?? size;
        entry.bytes = size;
        entry.percent = 100;
        entry.status = 'installed';
        options.hooks.onProgress(mergeProgress(progress));
        return;
      }
    }
  }

  const head = await checkUrl(file.url, options.hooks.fetch, options.token);
  if (!head.ok) {
    entry.status = 'failed';
    entry.error = head.message ?? `HEAD check failed (HTTP ${head.status ?? 'unknown'}).`;
    options.hooks.onProgress(mergeProgress(progress));
    const error = new Error(entry.error);
    Object.assign(error, { headFailure: head.failure });
    throw error;
  }
  entry.total = head.contentLength ?? 0;
  options.hooks.onProgress(mergeProgress(progress));

  let resumed = 0;
  if (fs.existsSync(partPath)) resumed = fs.statSync(partPath).size;
  if (entry.total > 0) {
    const free = await options.hooks.diskFree(dir);
    if (free < entry.total - resumed) {
      entry.status = 'failed';
      entry.error = `Not enough free disk space: need ${formatBytes(entry.total - resumed)}, have ${formatBytes(free)}.`;
      options.hooks.onProgress(mergeProgress(progress));
      throw new Error(entry.error);
    }
  }

  let lastAttempt = 0;
  for (let attempt = 0; attempt < RETRY_ATTEMPTS; attempt += 1) {
    if (options.signal.aborted) throw new DOMException('Download canceled', 'AbortError');
    await waitForPause(options.pause, options.signal);
    try {
      const start = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
      const headers = { ...hfHeaders(file.url, options.token), ...(start > 0 ? { Range: `bytes=${start}-` } : {}) };
      const response = await options.hooks.fetch(file.url, { headers, signal: options.signal });
      if (response.status === 401 || response.status === 403) {
        entry.status = 'failed';
        entry.error =
          'HTTP 401/403: add a free Hugging Face token in Settings and accept the model terms, then retry.';
        options.hooks.onProgress(mergeProgress(progress));
        throw new Error(entry.error);
      }
      if (response.status === 404 || response.status === 410) {
        entry.status = 'failed';
        entry.error =
          head.message ?? 'HTTP 404: this link is broken or the file moved. Use “Report broken link”.';
        options.hooks.onProgress(mergeProgress(progress));
        throw new Error(entry.error);
      }
      if (response.status === 416 && start > 0) {
        fs.rmSync(partPath, { force: true });
        continue;
      }
      if (!response.ok && response.status !== 206) {
        throw new Error(`HTTP ${response.status}`);
      }
      const append = response.status === 206 && start > 0;
      const stream = readBody(response);
      if (!stream) throw new Error('Server returned no download body.');
      const writer = fs.createWriteStream(partPath, { flags: append ? 'a' : 'w' });
      const reader = stream.getReader();
      let windowBytes = 0;
      let windowStart = options.hooks.now();
      entry.status = 'downloading';
      entry.bytes = append ? start : 0;
      options.hooks.onProgress(mergeProgress(progress));

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        await new Promise<void>((resolve, reject) => {
          writer.write(chunk, (error) => (error ? reject(error) : resolve()));
        });
        entry.bytes += chunk.length;
        windowBytes += chunk.length;
        const now = options.hooks.now();
        const elapsed = Math.max(1, now - windowStart);
        if (elapsed >= 500) {
          entry.speedBps = Math.round((windowBytes / elapsed) * 1000);
          windowBytes = 0;
          windowStart = now;
          options.hooks.onProgress(mergeProgress(progress));
        }
      }
      await new Promise<void>((resolve, reject) => {
        writer.end((error?: Error | null) => (error ? reject(error) : resolve()));
      });
      entry.status = 'verifying';
      options.hooks.onProgress(mergeProgress(progress));
      await waitForPause(options.pause, options.signal);

      if (file.sha256) {
        const valid = await verifyChecksum(partPath, file.sha256);
        if (!valid) {
          entry.warning =
            file.sha256Trust === 'third_party'
              ? 'Checksum mismatch (third-party hash). Keeping the file; please verify it yourself.'
              : undefined;
          if (!entry.warning) {
            fs.rmSync(partPath, { force: true });
            throw new Error('Checksum mismatch. The partial file was discarded.');
          }
        } else {
          entry.warning = undefined;
        }
      } else {
        entry.warning = undefined;
      }
      fs.renameSync(partPath, finalPath);
      entry.status = 'installed';
      entry.bytes = fs.statSync(finalPath).size;
      entry.total = entry.total || entry.bytes;
      entry.percent = 100;
      entry.speedBps = null;
      entry.etaSec = null;
      options.hooks.onProgress(mergeProgress(progress));
      return;
    } catch (error) {
      if (isAbort(error) || options.signal.aborted) throw error;
      lastAttempt = attempt + 1;
      if (lastAttempt >= RETRY_ATTEMPTS) {
        entry.status = 'failed';
        entry.error = error instanceof Error ? error.message : String(error);
        options.hooks.onProgress(mergeProgress(progress));
        throw error;
      }
      await options.hooks.sleep(RETRY_BASE_MS * 2 ** attempt);
    }
  }
  throw new Error(lastAttempt > 0 ? 'Download failed after retries.' : 'Download failed.');
}

async function verifyChecksum(file: string, expected: string): Promise<boolean> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve());
  });
  return hash.digest('hex') === expected.toLowerCase();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
}

export function statusLabel(status: DownloadStatus): string {
  return status;
}
