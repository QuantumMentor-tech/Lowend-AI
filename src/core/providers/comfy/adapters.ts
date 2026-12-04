import type { ProviderAdapter, ProviderCallResult, ProviderRequest } from '../types';
import { ProviderError } from '../errors';
import { comfyManager } from './runtime';

function unavailable(message: string): ProviderError {
  return new ProviderError({ code: 'config', provider: 'comfyui-local', message, retryable: false });
}

function dimensions(aspect: string | undefined, width: number, height: number): { width: number; height: number } {
  if (aspect === '9:16') return { width: height, height: width };
  if (aspect === '1:1') return { width, height: width };
  return { width, height };
}

async function runMedia(
  request: ProviderRequest,
  offeringModel: string,
  values: Record<string, unknown>,
): Promise<ProviderCallResult> {
  const manager = comfyManager();
  const workflow = offeringModel.replace(/^comfy:/, '');
  const output = await manager.generate(workflow, values);
  return {
    usage: { units: 1, unit: request.kind },
    binary: { bytes: output.bytes, mime: output.mime },
    asset: { mime: output.mime, bytes: output.bytes.length, meta: { filename: output.filename } },
  };
}

export const comfyImageAdapter: ProviderAdapter = {
  api: 'comfyui-image',
  kind: 'image',
  async run(request, ctx) {
    if (request.kind !== 'image') throw unavailable('ComfyUI image adapter received a non-image request.');
    const { width, height } = dimensions(request.aspect, 1024, 576);
    return runMedia(request, ctx.offering.model, {
      prompt: request.prompt,
      negative: 'text, watermark, logo, low quality, deformed',
      width,
      height,
      seed: Math.floor(Math.random() * 2 ** 31),
    });
  },
};

export const comfyVideoAdapter: ProviderAdapter = {
  api: 'comfyui-video',
  kind: 'video',
  async run(request, ctx) {
    if (request.kind !== 'video') throw unavailable('ComfyUI video adapter received a non-video request.');
    const { width, height } = dimensions(request.aspect, 640, 640);
    const length = Math.max(1, Math.round(Math.max(1, request.seconds) * 16));
    if (ctx.offering.model.includes('14b') && !request.prompt) {
      throw unavailable('Wan 2.2 14B needs a start image; use the 5B workflow or upload a scene image.');
    }
    return runMedia(request, ctx.offering.model, {
      prompt: request.prompt,
      negative: 'text, watermark, logo, low quality, deformed',
      width,
      height,
      length,
      seed: Math.floor(Math.random() * 2 ** 31),
      start_image: 'lowend-start.png',
    });
  },
};

export const comfyMusicAdapter: ProviderAdapter = {
  api: 'comfyui-music',
  kind: 'music',
  async run(request, ctx) {
    if (request.kind !== 'music') throw unavailable('ComfyUI music adapter received a non-music request.');
    const result = await runMedia(request, ctx.offering.model, {
      prompt: request.prompt,
      lyrics: '[inst]\\n[verse]\\n',
      seconds: Math.max(5, Math.round(request.seconds)),
      seed: Math.floor(Math.random() * 2 ** 31),
    });
    return {
      ...result,
      audio: result.binary,
    };
  },
};
