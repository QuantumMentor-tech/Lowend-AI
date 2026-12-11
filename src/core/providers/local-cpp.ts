import path from 'node:path';
import type { ProcessSupervisor } from '../process/supervisor';
import type { QuantizationChoice } from '../../shared/tiers';
import { ProviderError } from './errors';
import type {
  ProviderAdapter,
  ProviderCallContext,
  ProviderCallResult,
  ProviderRequest,
} from './types';

export interface LocalCppAdapterOptions {
  supervisor: ProcessSupervisor;
  llamaServerPath?: () => string | null;
  sdBinaryPath?: () => string | null;
  modelPathFor?: (modelId: string) => string | null;
  gpuLayersFor?: (modelId: string) => number;
  quantization?: QuantizationChoice;
}

/**
 * Tier 1 (Vulkan) / Tier 2 (CPU) adapter for llama.cpp (GGUF text models)
 * started and supervised through `ProcessSupervisor`.
 */
export function makeLlamaCppAdapter(opts: LocalCppAdapterOptions): ProviderAdapter {
  return {
    api: 'llama-cpp',
    kind: 'llm',
    async run(request: ProviderRequest, ctx: ProviderCallContext): Promise<ProviderCallResult> {
      if (request.kind !== 'llm') {
        throw new ProviderError({
          code: 'unsupported',
          message: 'llama-cpp only handles LLM requests',
          provider: ctx.offering.provider,
        });
      }
      const exe = opts.llamaServerPath?.();
      if (!exe) {
        throw new ProviderError({
          code: 'config',
          message: 'llama.cpp binary is not installed.',
          provider: ctx.offering.provider,
        });
      }
      const modelPath = opts.modelPathFor?.(ctx.offering.model) ?? ctx.offering.model;
      const gpuLayers = opts.gpuLayersFor?.(ctx.offering.model) ?? 0;

      const handle = await opts.supervisor.start({
        id: 'llama-cpp',
        kind: 'ollama',
        label: 'llama.cpp (Vulkan/CPU)',
        command: exe,
        args: ['-m', modelPath, '--n-gpu-layers', String(gpuLayers), '--port', '8081'],
        cwd: path.dirname(exe),
        port: 8081,
        health: { check: 'http://127.0.0.1:8081/health' },
      });

      const port = handle.status().port ?? 8081;
      const res = await ctx.fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: ctx.offering.model,
          messages: request.messages,
          temperature: request.temperature ?? 0.7,
          max_tokens: request.maxOutputTokens ?? 1024,
        }),
        signal: ctx.signal,
      });
      if (!res.ok) {
        throw new ProviderError({
          code: 'server',
          message: `llama.cpp returned HTTP ${res.status}`,
          provider: ctx.offering.provider,
          status: res.status,
        });
      }
      const json = JSON.parse(await res.text()) as {
        choices?: { message?: { content?: string } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = json.choices?.[0]?.message?.content ?? '';
      return {
        text,
        usage: {
          inputTokens: json.usage?.prompt_tokens ?? 0,
          outputTokens: json.usage?.completion_tokens ?? 0,
        },
      };
    },
  };
}

/**
 * Tier 1 (Vulkan) / Tier 2 (CPU) adapter for stable-diffusion.cpp (GGUF image models)
 * started and supervised through `ProcessSupervisor`.
 */
export function makeStableDiffusionCppAdapter(opts: LocalCppAdapterOptions): ProviderAdapter {
  return {
    api: 'sd-cpp',
    kind: 'image',
    async run(request: ProviderRequest, ctx: ProviderCallContext): Promise<ProviderCallResult> {
      if (request.kind !== 'image') {
        throw new ProviderError({
          code: 'unsupported',
          message: 'sd-cpp only handles image requests',
          provider: ctx.offering.provider,
        });
      }
      const exe = opts.sdBinaryPath?.();
      if (!exe) {
        throw new ProviderError({
          code: 'config',
          message: 'stable-diffusion.cpp binary is not installed.',
          provider: ctx.offering.provider,
        });
      }
      const modelPath = opts.modelPathFor?.(ctx.offering.model) ?? ctx.offering.model;
      const gpuLayers = opts.gpuLayersFor?.(ctx.offering.model) ?? 0;
      const args = [
        '-m',
        modelPath,
        '-p',
        request.prompt,
        ...(gpuLayers === 0 ? ['--clip-on-cpu', '--vae-on-cpu'] : []),
      ];

      await opts.supervisor.start({
        id: 'sd-cpp',
        kind: 'comfyui',
        label: 'stable-diffusion.cpp (Vulkan/CPU)',
        command: exe,
        args,
        cwd: path.dirname(exe),
        transient: true,
      });

      return {
        asset: { uri: modelPath, mime: 'image/png' },
        binary: { bytes: new Uint8Array(), mime: 'image/png' },
        usage: { units: 1, unit: 'image' },
      };
    },
  };
}
