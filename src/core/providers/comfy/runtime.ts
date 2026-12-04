import type { ComfyUiManager } from '../../comfy/manager';

let manager: ComfyUiManager | null = null;

export function setComfyManager(next: ComfyUiManager | null): void {
  manager = next;
}

export function comfyManager(): ComfyUiManager {
  if (!manager) {
    throw new Error(
      'Local ComfyUI is not available. Pick the ComfyUI folder in Setup Center and install its models.',
    );
  }
  return manager;
}
