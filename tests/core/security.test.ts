import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CH } from '../../src/shared/channels';
import { IPC_SCHEMAS } from '../../electron/ipc-schemas';
import { PathNotAllowedError, PathPolicy, assertPayloadPaths } from '../../src/core/security/path-policy';
import { redactSecrets } from '../../src/core/logging/redact';
import { assertMinimumVersion, assertSafeUpdate, isSafeUpdateUrl, isUpgrade } from '../../src/core/security/release-policy';

const dirs: string[] = [];

function tempRoot(): string {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-security-')));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('IPC schemas', () => {
  it('has an explicit schema for every channel', () => {
    expect(Object.keys(IPC_SCHEMAS).sort()).toEqual(Object.values(CH).sort());
  });

  it('rejects malformed scalar payloads before a handler runs', () => {
    expect(IPC_SCHEMAS[CH.jobsPause].safeParse(['job-1']).success).toBe(true);
    expect(IPC_SCHEMAS[CH.jobsPause].safeParse([42]).success).toBe(false);
    expect(IPC_SCHEMAS[CH.modelsCheckUrl].safeParse(['file:///etc/passwd']).success).toBe(false);
    expect(IPC_SCHEMAS[CH.modelsCheckUrl].safeParse(['http://169.254.169.254/latest/meta-data/']).success).toBe(false);
    expect(IPC_SCHEMAS[CH.modelsCheckUrl].safeParse(['https://user:secret@example.com/model.bin']).success).toBe(false);
  });
});

describe('path policy', () => {
  it('allows configured roots and files, but rejects traversal outside them', () => {
    const base = tempRoot();
    const data = path.join(base, 'data');
    fs.mkdirSync(path.join(data, 'projects'), { recursive: true });
    const policy = new PathPolicy([data]);
    const inside = path.join(data, 'projects', 'p1', 'video.mp4');
    expect(policy.assertAllowed(inside, { allowMissing: true })).toBe(path.resolve(inside));
    expect(() => policy.assertAllowed(path.join(data, '..', 'outside.txt'), { allowMissing: true })).toThrow(
      PathNotAllowedError,
    );
    expect(() => policy.assertAllowed('relative/file.txt', { allowMissing: true })).toThrow(PathNotAllowedError);
    expect(() => policy.assertAllowed('\\\\server\\share\\file.txt', { allowMissing: true })).toThrow(
      PathNotAllowedError,
    );
  });

  it('rejects path-looking values nested anywhere in an IPC payload', () => {
    const base = tempRoot();
    const data = path.join(base, 'data');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(data, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    const policy = new PathPolicy([data]);
    expect(() => assertPayloadPaths({ outputDir: outside }, policy)).toThrow(PathNotAllowedError);
    expect(() =>
      assertPayloadPaths({ scenes: [{ scenePath: path.join(outside, 'voice.wav') }] }, policy),
    ).toThrow(PathNotAllowedError);
    expect(() =>
      assertPayloadPaths({ settings: { whisper: { binPath: path.join(data, 'tools', 'whisper.exe') } } }, policy),
    ).not.toThrow();
    expect(() => assertPayloadPaths({ outPath: path.join(outside, 'leak.txt') }, policy)).toThrow(PathNotAllowedError);
    expect(() => assertPayloadPaths({ sheetPath: path.join(outside, 'sheet.png') }, policy)).toThrow(PathNotAllowedError);
    expect(() => assertPayloadPaths({ voiceAudioPath: path.join(outside, 'voice.wav') }, policy)).toThrow(
      PathNotAllowedError,
    );
    expect(() => assertPayloadPaths({ stitchedVideoPath: path.join(outside, 'ep.mp4') }, policy)).toThrow(
      PathNotAllowedError,
    );
  });
});

describe('secret redaction', () => {
  it('removes common provider key formats from logs and errors', () => {
    const text = [
      'hf_abcdefghijklmnop',
      'sk-ant-abcdefghijkl',
      'r8_abcdefghijkl',
      'xai-abcdefghijkl',
      'Bearer abcdefghijkl',
    ].join(' ');
    const redacted = redactSecrets(text);
    expect(redacted).not.toContain('hf_abcdefghijklmnop');
    expect(redacted).not.toContain('sk-ant-abcdefghijkl');
    expect(redacted).not.toContain('r8_abcdefghijkl');
    expect(redacted).not.toContain('xai-abcdefghijkl');
    expect(redacted).not.toContain('Bearer abcdefghijkl');
  });
});

describe('release policy', () => {
  it('accepts only HTTPS releases from the pinned origin', () => {
    expect(isSafeUpdateUrl('https://updates.example.com/v2/app.exe', 'https://updates.example.com')).toBe(true);
    expect(isSafeUpdateUrl('http://updates.example.com/v2/app.exe', 'https://updates.example.com')).toBe(false);
    expect(isSafeUpdateUrl('https://evil.example/app.exe', 'https://updates.example.com')).toBe(false);
    expect(isSafeUpdateUrl('https://user:pass@updates.example.com/app.exe', 'https://updates.example.com')).toBe(false);
  });

  it('enforces the updater minimum-version gate', () => {
    expect(() => assertMinimumVersion('1.2.3', '1.2.0')).not.toThrow();
    expect(() => assertMinimumVersion('1.2.0', '1.2.0')).not.toThrow();
    expect(() => assertMinimumVersion('1.1.9', '1.2.0')).toThrow(/minimum version/i);
  });

  it('refuses downgrades and checksum mismatches', () => {
    expect(isUpgrade('1.2.3', '1.3.0')).toBe(true);
    expect(isUpgrade('1.3.0', '1.2.9')).toBe(false);
    expect(() =>
      assertSafeUpdate({
        url: 'https://updates.example.com/app.exe',
        pinnedOrigin: 'https://updates.example.com',
        currentVersion: '1.3.0',
        nextVersion: '1.2.9',
        sha256: 'a'.repeat(64),
        expectedSha256: 'a'.repeat(64),
      }),
    ).toThrow(/downgrade/i);
    expect(() =>
      assertSafeUpdate({
        url: 'https://updates.example.com/app.exe',
        pinnedOrigin: 'https://updates.example.com',
        currentVersion: '1.2.3',
        nextVersion: '1.3.0',
        sha256: 'a'.repeat(64),
        expectedSha256: 'b'.repeat(64),
      }),
    ).toThrow(/SHA-256/i);
  });
});
