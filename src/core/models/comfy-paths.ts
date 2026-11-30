import fs from 'node:fs';
import path from 'node:path';

export interface ComfyUiPathsResult {
  ok: boolean;
  error?: string;
  warning?: string;
  created: string[];
}

/**
 * Register our model folders with ComfyUI via extra_model_paths.yaml.
 * Folders are created outside ComfyUI/models when needed, so an uninstall
 * never removes the user's models.
 */
export function configureComfyUiPaths(
  comfyUiPath: string,
  modelsDir: string,
  subfolders: string[],
): ComfyUiPathsResult {
  const created: string[] = [];
  if (!comfyUiPath || !fs.existsSync(comfyUiPath)) {
    return { ok: false, error: 'ComfyUI folder not found. Choose your ComfyUI installation folder first.', created };
  }
  const configPath = path.join(comfyUiPath, 'extra_model_paths.yaml');
  const lines = ['lowend_ai:', '  base_path: ' + modelsDir.replace(/\\/g, '/')];
  for (const sub of subfolders) {
    const folder = path.join(modelsDir, sub);
    if (!fs.existsSync(folder)) {
      fs.mkdirSync(folder, { recursive: true });
      created.push(folder);
    }
    lines.push(`  ${sub}: ${sub}`);
  }
  let existing = '';
  if (fs.existsSync(configPath)) {
    existing = fs.readFileSync(configPath, 'utf8');
    if (/^lowend_ai:/m.test(existing)) {
      existing = existing.replace(/^lowend_ai:[\s\S]*?(?=^\S|\s*$)/m, lines.join('\n'));
    } else {
      existing = `${existing.trimEnd()}\n${lines.join('\n')}\n`;
    }
  } else {
    existing = `${lines.join('\n')}\n`;
  }
  fs.writeFileSync(configPath, existing, 'utf8');
  return {
    ok: true,
    warning: 'Restart ComfyUI so it picks up the new model paths.',
    created,
  };
}

export function modelTargetDir(modelsDir: string, group: string, file: { destSub?: string; extractTo?: string }): string {
  if (file.extractTo) return path.resolve(modelsDir, '..', file.extractTo);
  if (file.destSub) return path.join(modelsDir, file.destSub);
  return path.join(modelsDir, group);
}
