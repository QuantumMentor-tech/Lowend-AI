import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { checkUrl, downloadFile, makeProgress, type DownloadHooks } from '../../src/core/models/downloader';
import type { CatalogFile } from '../../src/shared/models';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-download-'));
}

function response(body: string, status = 200, headers: Record<string, string> = {}): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(body));
      controller.close();
    },
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    url: 'https://example.test/model.bin',
    headers: new Headers(headers),
    body: stream,
  } as unknown as Response;
}

function hooks(fetch: DownloadHooks['fetch']): DownloadHooks {
  return {
    fetch,
    now: Date.now,
    sleep: async () => undefined,
    diskFree: async () => 1024 * 1024 * 1024,
    onProgress: () => undefined,
  };
}

describe('model downloader', () => {
  it('classifies HEAD failures for moved, token and offline links', async () => {
    const moved = await checkUrl('https://example.test/a', async () => response('', 404));
    expect(moved.failure).toBe('moved');
    const token = await checkUrl('https://example.test/a', async () => response('', 403));
    expect(token.failure).toBe('token');
    const offline = await checkUrl('https://example.test/a', async () => { throw new Error('offline'); });
    expect(offline.failure).toBe('offline');
  });

  it('downloads a file, checks its size and verifies the checksum', async () => {
    const dir = tempDir();
    try {
      const content = 'hello model';
      const sha256 = createHash('sha256').update(content).digest('hex');
      const file: CatalogFile = { filename: 'model.bin', url: 'https://example.test/model.bin', sha256 };
      const progress = makeProgress('m', [file]);
      const fetch = vi.fn(async () => response(content, 200, { 'content-length': String(content.length) }));
      await downloadFile(file, {
        id: 'm',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, progress);
      expect(fs.readFileSync(path.join(dir, 'model.bin'), 'utf8')).toBe(content);
      expect(progress.files[0].status).toBe('installed');
      expect(progress.files[0].percent).toBe(100);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resumes a partial download with a Range request', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = { filename: 'model.bin', url: 'https://example.test/model.bin' };
      fs.writeFileSync(path.join(dir, 'model.bin.part'), 'hello ');
      const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'HEAD') return response('', 200, { 'content-length': '11' });
        expect(init?.headers).toMatchObject({ Range: 'bytes=6-' });
        return response('model', 206, { 'content-length': '11' });
      });
      const progress = makeProgress('m', [file]);
      await downloadFile(file, {
        id: 'm',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, progress);
      expect(fs.readFileSync(path.join(dir, 'model.bin'), 'utf8')).toBe('hello model');
      expect(fs.existsSync(path.join(dir, 'model.bin.part'))).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips an already installed file with a correct checksum', async () => {
    const dir = tempDir();
    try {
      const content = 'installed';
      const sha256 = createHash('sha256').update(content).digest('hex');
      fs.writeFileSync(path.join(dir, 'model.bin'), content);
      const file: CatalogFile = { filename: 'model.bin', url: 'https://example.test/model.bin', sha256 };
      const progress = makeProgress('m', [file]);
      const fetch = vi.fn(async () => response(''));
      await downloadFile(file, {
        id: 'm',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, progress);
      expect(fetch).not.toHaveBeenCalled();
      expect(progress.files[0].status).toBe('installed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('discards a file whose official checksum is wrong', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = {
        filename: 'model.bin',
        url: 'https://example.test/model.bin',
        sha256: createHash('sha256').update('good').digest('hex'),
      };
      const progress = makeProgress('m', [file]);
      const fetch = vi.fn(async () => response('bad', 200, { 'content-length': '3' }));
      await expect(
        downloadFile(file, {
          id: 'm',
          files: [file],
          targetDir: () => dir,
          signal: new AbortController().signal,
          hooks: hooks(fetch),
        }, progress),
      ).rejects.toThrow(/Checksum mismatch/);
      expect(fs.existsSync(path.join(dir, 'model.bin'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'model.bin.part'))).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps a third-party checksum mismatch with a warning', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = {
        filename: 'model.bin',
        url: 'https://example.test/model.bin',
        sha256: createHash('sha256').update('good').digest('hex'),
        sha256Trust: 'third_party',
      };
      const progress = makeProgress('m', [file]);
      const fetch = vi.fn(async () => response('bad', 200, { 'content-length': '3' }));
      await downloadFile(file, {
        id: 'm',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, progress);
      expect(fs.readFileSync(path.join(dir, 'model.bin'), 'utf8')).toBe('bad');
      expect(progress.files[0].warning).toContain('third-party');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports an exact 404 message before downloading', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = { filename: 'model.bin', url: 'https://example.test/model.bin' };
      const progress = makeProgress('m', [file]);
      await expect(
        downloadFile(file, {
          id: 'm',
          files: [file],
          targetDir: () => dir,
          signal: new AbortController().signal,
          hooks: hooks(async () => response('', 404)),
        }, progress),
      ).rejects.toThrow(/no longer available/);
      expect(progress.files[0].status).toBe('failed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('restarts from zero when the server ignores Range', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = { filename: 'model.bin', url: 'https://example.test/model.bin' };
      fs.writeFileSync(path.join(dir, 'model.bin.part'), 'hello ');
      const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'HEAD') return response('', 200, { 'content-length': '11' });
        expect(init?.headers).toMatchObject({ Range: 'bytes=6-' });
        return response('hello model', 200, { 'content-length': '11' });
      });
      const progress = makeProgress('m', [file]);
      await downloadFile(file, {
        id: 'm',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, progress);
      expect(fs.readFileSync(path.join(dir, 'model.bin'), 'utf8')).toBe('hello model');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never fetches the same shared file twice for two items', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = {
        filename: 'shared.bin',
        url: 'https://example.test/shared.bin',
        shared: true,
      };
      const fetch = vi.fn(async () => response('shared', 200, { 'content-length': '6' }));
      await downloadFile(file, {
        id: 'item-a',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, makeProgress('item-a', [file]));
      const calls = fetch.mock.calls.length;

      const second = makeProgress('item-b', [file]);
      await downloadFile(file, {
        id: 'item-b',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: hooks(fetch),
      }, second);
      expect(fetch.mock.calls.length).toBe(calls);
      expect(second.files[0].status).toBe('installed');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to start when there is not enough free disk space', async () => {
    const dir = tempDir();
    try {
      const file: CatalogFile = { filename: 'model.bin', url: 'https://example.test/model.bin' };
      const progress = makeProgress('m', [file]);
      const h = hooks(async () => response('abcd', 200, { 'content-length': '4' }));
      h.diskFree = async () => 1;
      await expect(downloadFile(file, {
        id: 'm',
        files: [file],
        targetDir: () => dir,
        signal: new AbortController().signal,
        hooks: h,
      }, progress)).rejects.toThrow('Not enough free disk space');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
