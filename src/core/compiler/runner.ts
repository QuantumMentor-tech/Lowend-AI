import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CompiledRenderResult, ScenePreflight } from '../../shared/compiler';
import type { SceneBreakdown } from '../../shared/director';
import type { ConsistencyEntity } from '../../shared/libraries';
import type { VideoCapabilityRegistry } from '../../shared/providers';
import { capabilityFor } from '../providers/capabilities';
import { compileBreakdownPreflights } from './compiler';

export interface VideoExecutionRequest {
  modelId: string;
  provider: string;
  prompt: string;
  durationSec: number;
  aspect: string;
  resolution: string;
  previousLastFramePath: string | null;
  framePaths: string[];
  referenceImages: { token: string; path: string }[];
  compiledRequest: Record<string, unknown>;
}

export interface VideoExecutionResult {
  clipBytes: Uint8Array;
  lastFrameBytes?: Uint8Array;
}

export interface SubmitCompiledVideoDeps {
  entities: readonly ConsistencyEntity[];
  registry: VideoCapabilityRegistry;
  outDir: string;
  /** Execute a single sub-clip against a provider (supports mocked providers in tests). */
  executeClip: (req: VideoExecutionRequest) => Promise<VideoExecutionResult>;
  /** Assemble complete media files into one playable video. */
  stitchClips: (clipPaths: string[], outPath: string) => Promise<void>;
}

export async function submitCompiledVideoJob(
  input: {
    projectId: string;
    breakdown: SceneBreakdown;
    modelId: string;
    failoverModels?: string[];
    requestedDurationSec?: number;
    requestedResolution?: string;
    requestedAspect?: string;
    preferTwoPassOnConflict?: boolean;
  },
  deps: SubmitCompiledVideoDeps,
): Promise<CompiledRenderResult> {
  const jobId = `vjob-${randomUUID()}`;
  const jobDir = path.join(deps.outDir, jobId);
  fs.mkdirSync(jobDir, { recursive: true });

  const candidateModels = [input.modelId, ...(input.failoverModels ?? [])];
  const preflights: ScenePreflight[] = compileBreakdownPreflights({
    projectId: input.projectId,
    breakdown: input.breakdown,
    entities: deps.entities,
    registry: deps.registry,
    modelId: input.modelId,
    requestedDurationSec: input.requestedDurationSec,
    requestedResolution: input.requestedResolution,
    requestedAspect: input.requestedAspect,
    preferTwoPassOnConflict: input.preferTwoPassOnConflict,
  });

  const sceneResults: CompiledRenderResult['sceneResults'] = [];
  const allSceneClips: string[] = [];
  let prevSceneLastFramePath: string | null = null;

  for (const preflight of preflights) {
    const clipPaths: string[] = [];
    let currentLastFramePath: string | null = prevSceneLastFramePath;
    let providerUsed = preflight.provider;
    let totalAttempts = 0;

    for (const sub of preflight.subClips) {
      let succeeded = false;
      let lastErr: unknown = null;

      for (const candidateModelId of candidateModels) {
        totalAttempts++;
        const cap = capabilityFor(deps.registry, candidateModelId);
        const provider = cap?.provider ?? preflight.provider;
        const supportsChain = Boolean(cap?.limits?.supportsLastFrameChaining);

        try {
          const res = await deps.executeClip({
            modelId: candidateModelId,
            provider,
            prompt: sub.prompt,
            durationSec: sub.durationSec,
            aspect: preflight.aspect,
            resolution: preflight.resolution,
            previousLastFramePath: supportsChain ? currentLastFramePath : null,
            framePaths: sub.framePaths,
            referenceImages: preflight.attachedAssets.flatMap((asset) => asset.imagePath
              ? [{ token: asset.modelToken, path: asset.imagePath }] : []),
            compiledRequest: preflight.exactRequestPayload,
          });
          if (res.clipBytes.byteLength === 0) throw new Error('The video provider returned an empty clip.');

          const clipPath = path.join(
            jobDir,
            `scene_${String(preflight.sceneIndex).padStart(2, '0')}_sub_${sub.subClipIndex}.mp4`,
          );
          fs.writeFileSync(clipPath, res.clipBytes);
          clipPaths.push(clipPath);
          providerUsed = provider;

          if (supportsChain && res.lastFrameBytes) {
            const lfPath = path.join(
              jobDir,
              `scene_${String(preflight.sceneIndex).padStart(2, '0')}_sub_${sub.subClipIndex}_last.png`,
            );
            fs.writeFileSync(lfPath, res.lastFrameBytes);
            currentLastFramePath = lfPath;
          }
          succeeded = true;
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!succeeded) {
        throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? 'All providers failed'));
      }
    }

    const stitchedPath = path.join(
      jobDir,
      `scene_${String(preflight.sceneIndex).padStart(2, '0')}_stitched.mp4`,
    );
    await deps.stitchClips(clipPaths, stitchedPath);

    allSceneClips.push(stitchedPath);
    prevSceneLastFramePath = currentLastFramePath;

    sceneResults.push({
      sceneIndex: preflight.sceneIndex,
      clipPaths,
      stitchedPath,
      lastFramePath: currentLastFramePath,
      providerUsed,
      attempts: totalAttempts,
      compiledRequest: preflight.exactRequestPayload,
    });
  }

  const finalStitchedPath = path.join(jobDir, `${jobId}_final.mp4`);
  await deps.stitchClips(allSceneClips, finalStitchedPath);

  const result: CompiledRenderResult = {
    jobId,
    projectId: input.projectId,
    modelId: input.modelId,
    provider: preflights[0]?.provider ?? 'generic',
    sceneResults,
    finalStitchedPath,
    createdAt: Date.now(),
  };

  // Persist compiled requests + result for reproducibility
  const manifestPath = path.join(deps.outDir, `${jobId}_manifest.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(result, null, 2), 'utf8');

  return result;
}
