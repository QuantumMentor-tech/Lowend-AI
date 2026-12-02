import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeTier, parseModelCatalog, tierReason, tierSupported } from '../../src/core/models/catalog';

const catalogPath = path.resolve(__dirname, '../../resources/model_catalog.json');

describe('model catalog', () => {
  it('parses the shipped catalog without issues and normalizes legacy tiers', () => {
    const raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as unknown;
    const result = parseModelCatalog(raw);
    expect(result.issues).toEqual([]);
    expect(result.catalog.items.length).toBeGreaterThan(10);
    expect(result.catalog.items.find((item) => item.id === 'ollama_qwen25vl_7b')?.tier).toBe('gpu8');
    const chatterbox = result.catalog.items.find((item) => item.id === 'chatterbox_voice');
    expect(chatterbox?.installType).toBe('files_plus_python_package');
    expect(chatterbox?.python?.engine).toBe('chatterbox');
    expect(chatterbox?.python?.requirements.cu124).toContain('requirements-cu124.txt');
    expect(normalizeTier('gpu8_or_16gb_ram')).toBe('gpu8');
    expect(normalizeTier('cpu')).toBe('cpu');
  });

  it('drops malformed entries instead of throwing', () => {
    const result = parseModelCatalog({
      version: 1,
      baseUrls: { hf: 'https://huggingface.co', comfyui_models_subfolders: ['vae'] },
      items: [
        { id: 'a', name: 'A', group: 'captions', tier: 'cpu', installType: 'files', files: [{ filename: 'a.bin', url: 'not-a-url' }] },
        { id: 'b', name: 'B', group: 'captions', tier: 'cpu', installType: 'files', files: [{ filename: 'b.bin', url: 'https://example.test/b.bin' }] },
      ],
    });
    expect(result.catalog.items.map((item) => item.id)).toEqual(['b']);
    expect(result.issues.some((issue) => issue.includes('invalid URL'))).toBe(true);
  });

  it('reports unsupported hardware reasons', () => {
    expect(tierSupported('cpu', 'cpu', 8)).toBe(true);
    expect(tierSupported('gpu8', 'gpu4', 8)).toBe(false);
    expect(tierSupported('gpu8', 'cpu', 16)).toBe(true);
    expect(tierReason('gpu16', 'gpu8', 16)).toContain('16 GB VRAM');
  });
});
