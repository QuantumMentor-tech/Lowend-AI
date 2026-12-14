import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  loadArchitectureAllowlist,
  scanModelFolder,
} from '../../src/core/models/scanner';
import type { ModelItem } from '../../src/shared/models';

function buildSafetensorsBuffer(
  headerObj: Record<string, unknown>,
  tensorByteLength: number,
): Buffer {
  const jsonBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const lenBuf = Buffer.alloc(8);
  lenBuf.writeBigUInt64LE(BigInt(jsonBuf.length), 0);
  const dataBuf = Buffer.alloc(tensorByteLength, 0x01);
  return Buffer.concat([lenBuf, jsonBuf, dataBuf]);
}

function buildGgufString(s: string): Buffer {
  const strBuf = Buffer.from(s, 'utf8');
  const lenBuf = Buffer.alloc(8);
  lenBuf.writeBigUInt64LE(BigInt(strBuf.length), 0);
  return Buffer.concat([lenBuf, strBuf]);
}

function buildGgufBuffer(arch: string, name: string): Buffer {
  const magic = Buffer.from('GGUF', 'ascii');
  const header = Buffer.alloc(20);
  header.writeUInt32LE(3, 0); // version 3
  header.writeBigUInt64LE(1n, 4); // 1 tensor
  header.writeBigUInt64LE(2n, 12); // 2 metadata KVs

  const typeStr = Buffer.alloc(4);
  typeStr.writeUInt32LE(8, 0); // GGUF_TYPE_STRING

  const kv1 = Buffer.concat([
    buildGgufString('general.architecture'),
    typeStr,
    buildGgufString(arch),
  ]);
  const kv2 = Buffer.concat([
    buildGgufString('general.name'),
    typeStr,
    buildGgufString(name),
  ]);
  const tensorPayload = Buffer.alloc(32, 0x02);
  return Buffer.concat([magic, header, kv1, kv2, tensorPayload]);
}

describe('Local Model Folder Scanner & Header Classifier', () => {
  it('classifies valid safetensors, gguf, diffusers, onnx, and comfy checkpoints, and rejects truncated, wrong-extension, and unknown-architecture files', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lowend-scan-'));
    try {
      const allowlist = loadArchitectureAllowlist(
        path.resolve('resources', 'model_architecture_allowlist.json'),
      );

      // 1) Valid .safetensors (Wan 2.2 Video)
      const wanPath = path.join(dir, 'wan22_video.safetensors');
      const wanBuf = buildSafetensorsBuffer(
        {
          __metadata__: { 'modelspec.architecture': 'wan2.2' },
          'blocks.0.self_attn.q.weight': { dtype: 'F16', shape: [2, 2], data_offsets: [0, 8] },
        },
        8,
      );
      writeFileSync(wanPath, wanBuf);
      const wanSha = createHash('sha256').update(wanBuf).digest('hex');

      // 2) Valid .gguf (Llama Chat)
      const ggufPath = path.join(dir, 'llama3.gguf');
      writeFileSync(ggufPath, buildGgufBuffer('llama', 'Llama-3-8B'));

      // 3) Valid Diffusers folder (FluxPipeline Image)
      const diffDir = path.join(dir, 'flux-diffusers');
      mkdirSync(diffDir, { recursive: true });
      writeFileSync(
        path.join(diffDir, 'model_index.json'),
        JSON.stringify({ _class_name: 'FluxPipeline', _diffusers_version: '0.30.0' }),
      );

      // 4) Valid .onnx (Kokoro Audio)
      const onnxPath = path.join(dir, 'kokoro-v1.onnx');
      writeFileSync(
        onnxPath,
        Buffer.concat([Buffer.from([0x08, 0x09, 0x12, 0x06]), Buffer.from('kokoro_tts_model')]),
      );

      // 5) Valid ComfyUI checkpoint (.ckpt)
      const ckptPath = path.join(dir, 'sdxl_base.ckpt');
      writeFileSync(
        ckptPath,
        Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('StableDiffusionXL_data')]),
      );

      // 6) Truncated .safetensors (claims 1024 tensor bytes, file only has 4)
      const truncPath = path.join(dir, 'broken_trunc.safetensors');
      writeFileSync(
        truncPath,
        buildSafetensorsBuffer(
          {
            __metadata__: { 'modelspec.architecture': 'sdxl' },
            'weight': { dtype: 'F16', shape: [32, 32], data_offsets: [0, 1024] },
          },
          4,
        ),
      );

      // 7) Wrong extension (GGUF magic inside a .safetensors filename!)
      const wrongExtPath = path.join(dir, 'disguised.safetensors');
      writeFileSync(wrongExtPath, buildGgufBuffer('llama', 'Disguised'));

      // 8) Unknown architecture -> Unsupported, never run
      const unknownPath = path.join(dir, 'alien.safetensors');
      writeFileSync(
        unknownPath,
        buildSafetensorsBuffer(
          {
            __metadata__: { 'modelspec.architecture': 'alien_arch_99' },
            'x': { dtype: 'F16', shape: [2], data_offsets: [0, 4] },
          },
          4,
        ),
      );

      const catalogItems: ModelItem[] = [
        {
          id: 'wan22_test',
          name: 'Wan 2.2 Video',
          group: 'video',
          tier: 'gpu8',
          installType: 'files',
          description: 'Test',
          sizeApprox: '1 KB',
          files: [
            {
              url: 'https://example.test/wan22_video.safetensors',
              filename: 'wan22_video.safetensors',
              sha256: wanSha,
            },
          ],
          license: 'Apache-2.0',
        },
      ];

      const scan = await scanModelFolder(dir, {
        allowlist,
        catalogItems,
        confirmedIds: new Set<string>(),
      });

      const byName = new Map(scan.entries.map((e) => [e.fileName, e]));

      // Valid safetensors + catalog hash match
      const wan = byName.get('wan22_video.safetensors')!;
      expect(wan.detectedFormat).toBe('safetensors');
      expect(wan.integrity).toBe('valid');
      expect(wan.capability).toBe('Video');
      expect(wan.backend).toBe('comfyui');
      expect(wan.confidence).toBe('high');
      expect(wan.catalogMatchId).toBe('wan22_test');
      expect(wan.hashVerified).toBe(true);
      expect(scan.catalogMatchedIds).toContain('wan22_test');

      // Valid gguf
      const gguf = byName.get('llama3.gguf')!;
      expect(gguf.detectedFormat).toBe('gguf');
      expect(gguf.integrity).toBe('valid');
      expect(gguf.capability).toBe('Chat');
      expect(gguf.backend).toBe('ollama');
      expect(gguf.confidence).toBe('high');

      // Diffusers
      const diff = byName.get('flux-diffusers')!;
      expect(diff.detectedFormat).toBe('diffusers');
      expect(diff.capability).toBe('Image');
      expect(diff.integrity).toBe('valid');

      // ONNX
      const onnx = byName.get('kokoro-v1.onnx')!;
      expect(onnx.detectedFormat).toBe('onnx');
      expect(onnx.capability).toBe('Audio');
      expect(onnx.backend).toBe('kokoro');

      // ComfyUI checkpoint
      const ckpt = byName.get('sdxl_base.ckpt')!;
      expect(ckpt.detectedFormat).toBe('comfy_ckpt');
      expect(ckpt.capability).toBe('Image');

      // Truncated
      const trunc = byName.get('broken_trunc.safetensors')!;
      expect(trunc.integrity).toBe('truncated');
      expect(trunc.diagnostic).toContain('exceeds file size');
      expect(trunc.runnable).toBe(false);

      // Wrong extension
      const wrong = byName.get('disguised.safetensors')!;
      expect(wrong.detectedFormat).toBe('gguf');
      expect(wrong.integrity).toBe('wrong_extension');
      expect(wrong.runnable).toBe(false);

      // Unknown architecture -> Unsupported, never run
      const unknown = byName.get('alien.safetensors')!;
      expect(unknown.capability).toBe('Unsupported');
      expect(unknown.backend).toBeNull();
      expect(unknown.runnable).toBe(false);

      // Confirming valid wan model makes it runnable
      const confirmedScan = await scanModelFolder(dir, {
        allowlist,
        catalogItems,
        confirmedIds: new Set([wan.id, unknown.id]),
      });
      const wanConfirmed = confirmedScan.entries.find((e) => e.id === wan.id)!;
      const unknownConfirmed = confirmedScan.entries.find((e) => e.id === unknown.id)!;
      expect(wanConfirmed.runnable).toBe(true);
      expect(unknownConfirmed.runnable).toBe(false); // Unsupported is NEVER runnable!
    } finally {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        /* best effort */
      }
    }
  });

  it('handles unreadable model files without crashing the folder scan [BUG-004]', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lowend-scan-unreadable-'));
    const badFile = path.join(dir, 'locked.safetensors');
    writeFileSync(badFile, Buffer.from('placeholder'));
    const origStat = fs.statSync;
    const spy = vi.spyOn(fs, 'statSync').mockImplementation((p, opts) => {
      if (String(p) === badFile) {
        const err = new Error('EACCES: permission denied') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      }
      return origStat(p, opts as never);
    });
    try {
      const scan = await scanModelFolder(dir, { allowlist: { version: 1, entries: [] } });
      expect(scan.entries).toHaveLength(1);
      expect(scan.entries[0].integrity).toBe('corrupt');
      expect(scan.entries[0].runnable).toBe(false);
      expect(scan.entries[0].diagnostic).toContain('Unreadable model file');
    } finally {
      spy.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
