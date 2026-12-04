import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

interface WorkflowManifest {
  version: number;
  workflows: Array<{
    id: string;
    kind: string;
    path: string;
    version: number;
    source: string;
    nodes: string[];
    models: Array<{ directory: string; file: string }>;
  }>;
}

const root = path.resolve('workflows');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')) as WorkflowManifest;

describe('ComfyUI API workflows', () => {
  it('has a unique, versioned manifest entry for every workflow', () => {
    expect(manifest.version).toBe(1);
    expect(new Set(manifest.workflows.map((w) => w.id)).size).toBe(manifest.workflows.length);
    for (const workflow of manifest.workflows) {
      expect(workflow.version).toBeGreaterThan(0);
      expect(workflow.source).toMatch(/Comfy-Org|docs\.comfy\.org/);
      expect(fs.existsSync(path.join(root, workflow.path))).toBe(true);
    }
  });

  it('uses only declared official node types and model files', () => {
    for (const entry of manifest.workflows) {
      const workflow = JSON.parse(fs.readFileSync(path.join(root, entry.path), 'utf8')) as Record<
        string,
        { class_type?: string; inputs?: Record<string, unknown> }
      >;
      const nodes = new Set(entry.nodes);
      const models = new Set(entry.models.map((model) => model.file));
      for (const node of Object.values(workflow)) {
        expect(nodes.has(String(node.class_type)), `${entry.id}: ${node.class_type}`).toBe(true);
        for (const value of Object.values(node.inputs ?? {})) {
          if (typeof value === 'string' && /\.(safetensors|ckpt|pth|pt)$/i.test(value)) {
            expect(models.has(value), `${entry.id}: ${value}`).toBe(true);
          }
        }
      }
    }
  });

  it('references model folders that exist when a ComfyUI install is supplied', () => {
    const comfy = process.env.COMFYUI_PATH;
    if (!comfy) return;
    for (const entry of manifest.workflows) {
      for (const model of entry.models) {
        const file = path.join(comfy, 'models', model.directory, model.file);
        expect(fs.existsSync(file), `${entry.id}: ${file}`).toBe(true);
      }
    }
  });
});
