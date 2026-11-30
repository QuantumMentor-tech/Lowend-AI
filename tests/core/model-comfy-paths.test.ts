import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configureComfyUiPaths, modelTargetDir } from '../../src/core/models/comfy-paths';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-comfy-'));
}

describe('ComfyUI model paths', () => {
  it('creates model folders and writes extra_model_paths.yaml outside ComfyUI/models', () => {
    const root = tempDir();
    try {
      const comfy = path.join(root, 'ComfyUI');
      const models = path.join(root, 'models');
      fs.mkdirSync(comfy, { recursive: true });
      const result = configureComfyUiPaths(comfy, models, ['diffusion_models', 'vae']);
      expect(result.ok).toBe(true);
      expect(result.warning).toContain('Restart ComfyUI');
      expect(fs.statSync(path.join(models, 'diffusion_models')).isDirectory()).toBe(true);
      const yaml = fs.readFileSync(path.join(comfy, 'extra_model_paths.yaml'), 'utf8');
      expect(yaml).toContain('lowend_ai:');
      expect(yaml).toContain('diffusion_models: diffusion_models');
      expect(modelTargetDir(models, 'images', { destSub: 'diffusion_models' })).toBe(path.join(models, 'diffusion_models'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not duplicate the lowend_ai block on a second run', () => {
    const root = tempDir();
    try {
      const comfy = path.join(root, 'ComfyUI');
      const models = path.join(root, 'models');
      fs.mkdirSync(comfy, { recursive: true });
      configureComfyUiPaths(comfy, models, ['vae']);
      configureComfyUiPaths(comfy, models, ['vae']);
      const yaml = fs.readFileSync(path.join(comfy, 'extra_model_paths.yaml'), 'utf8');
      expect(yaml.match(/^lowend_ai:/gm)).toHaveLength(1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
