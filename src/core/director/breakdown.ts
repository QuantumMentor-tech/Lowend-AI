import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { SceneBreakdown, SceneBreakdownItem } from '../../shared/director';
import type { CameraPreset } from '../../shared/libraries';
import { extractJsonObject } from '../ai/json';
import type { CameraPresetStore } from '../camera';
import type { ConsistencyStore } from '../consistency';
import type { ImageReference } from '../providers/types';
import type { StudioService } from '../studio/service';
import type { DirectorLlmDeps } from './bible';

const FALLBACK_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

const SceneDialogueLineSchema = z.object({
  character: z.string().trim().min(1),
  line: z.string().trim().min(1),
  emotionalTone: z.string().trim().min(1),
});

const KeyframePromptSchema = z.object({
  slot: z.enum(['start', 'middle', 'end']),
  prompt: z.string().trim().min(4),
  imagePath: z.string().nullable().optional(),
});

export const SceneBreakdownItemSchema = z.object({
  sceneIndex: z.number().int().min(1),
  title: z.string().trim().min(1),
  dialogue: z.array(SceneDialogueLineSchema),
  cameraPresetId: z.string().trim().min(1),
  cameraAngle: z.string().trim().min(1),
  cameraMovement: z.string().trim().min(1),
  characterBehavior: z.string().trim().min(2),
  place: z.string().trim().min(1),
  lightingAndShadows: z.string().trim().min(2),
  weather: z.string().trim().min(2),
  backgroundActivity: z.string().trim().min(2),
  keyframePrompts: z.array(KeyframePromptSchema).min(2).max(3),
});

export const SceneBreakdownSchema = z.object({
  scenes: z.array(SceneBreakdownItemSchema).min(1),
});

function buildKeyframePromptsForScene(
  summary: string,
  place: string,
  lighting: string,
  mode: 2 | 3,
): SceneBreakdownItem['keyframePrompts'] {
  const base = `${place}, ${lighting}, ${summary.slice(0, 140)}`;
  if (mode === 3) {
    return [
      { slot: 'start', prompt: `Opening frame: ${base}`, imagePath: null },
      { slot: 'middle', prompt: `Mid-action beat: ${base}`, imagePath: null },
      { slot: 'end', prompt: `Closing beat: ${base}`, imagePath: null },
    ];
  }
  return [
    { slot: 'start', prompt: `Opening frame: ${base}`, imagePath: null },
    { slot: 'end', prompt: `Closing beat: ${base}`, imagePath: null },
  ];
}

export async function buildSceneBreakdown(
  input: {
    projectId: string;
    screenplayText: string;
    sceneFrameMode: 2 | 3;
    directorProvider?: string;
    directorModel?: string;
    defaultPlaceTag?: string;
  },
  deps: DirectorLlmDeps & { cameraStore: CameraPresetStore; consistencyStore?: ConsistencyStore },
): Promise<SceneBreakdown> {
  const defaultPlace =
    input.defaultPlaceTag ||
    deps.consistencyStore
      ?.list({ scope: 'project', projectId: input.projectId, type: 'place' })[0]?.tag ||
    '@lantern_courtyard';
  const presets: CameraPreset[] = deps.cameraStore.list();
  const defaultPreset = presets[0] ?? {
    id: 'cam-default',
    name: 'Standard Medium',
    style: 'Cinematic',
    shotSize: 'medium',
    lensAngle: '35mm · eye-level',
    movementPath: 'push-in',
    pacing: 'measured',
  };

  if (deps.runLlm) {
    try {
      const prompt = [
        `Break this screenplay into scenes. Return ONLY JSON matching {"scenes": [...]} with ${input.sceneFrameMode} keyframePrompts per scene.`,
        `Available Camera Presets: ${presets.slice(0, 8).map((p) => `${p.id} (${p.name})`).join(', ')}`,
        `Screenplay:\n${input.screenplayText.slice(0, 6000)}`,
      ].join('\n\n');
      const res = await deps.runLlm(prompt);
      const extracted = extractJsonObject(res.text);
      const parsed = SceneBreakdownSchema.parse(extracted ?? JSON.parse(res.text));
      const normalized = parsed.scenes.map((sc) => ({
        ...sc,
        keyframePrompts:
          sc.keyframePrompts.length === input.sceneFrameMode
            ? sc.keyframePrompts
            : buildKeyframePromptsForScene(
                sc.characterBehavior,
                sc.place,
                sc.lightingAndShadows,
                input.sceneFrameMode,
              ),
      }));
      return {
        projectId: input.projectId,
        sceneFrameMode: input.sceneFrameMode,
        scenes: normalized,
        approved: false,
        provider: res.provider,
        model: res.model,
      };
    } catch {
      // Deterministic schema-validated fallback below
    }
  }

  const blocks = input.screenplayText
    .split(/(?=##\s*Scene\s+\d+)/i)
    .map((b) => b.trim())
    .filter(Boolean);
  const sourceBlocks = blocks.length > 0 ? blocks : [input.screenplayText.trim() || 'Opening scene.'];

  const scenes: SceneBreakdownItem[] = sourceBlocks.map((block, idx) => {
    const preset = presets[idx % Math.max(1, presets.length)] ?? defaultPreset;
    const firstLine = block.split(/\r?\n/)[0]?.replace(/^#+\s*/, '').trim() || `Scene ${idx + 1}`;
    const snippet = block.replace(/^#+\s*[^\n]*\n?/, '').trim() || 'Character enters the scene.';

    return SceneBreakdownItemSchema.parse({
      sceneIndex: idx + 1,
      title: firstLine,
      dialogue: [
        {
          character: 'NARRATOR',
          line: snippet.slice(0, 160),
          emotionalTone: 'focused',
        },
      ],
      cameraPresetId: preset.id,
      cameraAngle: `${preset.name} (${preset.shotSize}, ${preset.lensAngle})`,
      cameraMovement: `${preset.movementPath} (${preset.pacing})`,
      characterBehavior: 'Characters hold eye contact and move deliberately across the frame.',
      place: defaultPlace,
      lightingAndShadows: 'Warm key light with soft architectural shadows',
      weather: 'Clear evening mist',
      backgroundActivity: 'Distant silhouettes and drifting lantern glow',
      keyframePrompts: buildKeyframePromptsForScene(
        snippet,
        defaultPlace,
        'Warm key light',
        input.sceneFrameMode,
      ),
    });
  });

  return {
    projectId: input.projectId,
    sceneFrameMode: input.sceneFrameMode,
    scenes,
    approved: false,
    provider: input.directorProvider || 'local-director',
    model: input.directorModel || 'deterministic-breakdown-v1',
  };
}

export async function renderSceneKeyframes(
  input: {
    projectId: string;
    breakdown: SceneBreakdown;
    part4Approved: boolean;
    imageModel?: string;
  },
  deps: {
    studioService: StudioService;
    consistencyStore: ConsistencyStore;
    generateImage?: (
      prompt: string,
      references: ImageReference[],
      outPath: string,
    ) => Promise<{ bytes: Uint8Array }>;
  },
): Promise<{ breakdown: SceneBreakdown; renderedCount: number }> {
  if (!input.part4Approved) {
    throw new Error('Part 4 consistency assets must be approved before rendering keyframes.');
  }

  const state = deps.studioService.state(input.projectId);
  const scenesDir = state?.folder
    ? path.join(state.folder.folderPath, 'Images_and_Consistency', 'Scenes')
    : path.join(process.cwd(), 'Images_and_Consistency', 'Scenes');
  fs.mkdirSync(scenesDir, { recursive: true });

  // Collect approved consistency sheet images as references
  const entities = deps.consistencyStore.list({ scope: 'project', projectId: input.projectId });
  const references: ImageReference[] = [];
  for (const entity of entities) {
    const refPath = entity.sheetPath || entity.images[0];
    if (refPath && fs.existsSync(refPath)) {
      references.push({
        bytes: new Uint8Array(fs.readFileSync(refPath)),
        mime: 'image/png',
      });
    }
  }

  let renderedCount = 0;
  const updatedScenes: SceneBreakdownItem[] = [];

  for (const scene of input.breakdown.scenes) {
    const updatedFrames: SceneBreakdownItem['keyframePrompts'] = [];
    for (const kf of scene.keyframePrompts) {
      const outPath = path.join(
        scenesDir,
        `scene_${String(scene.sceneIndex).padStart(2, '0')}_${kf.slot}.png`,
      );
      let bytes: Uint8Array = FALLBACK_PNG;
      if (deps.generateImage) {
        try {
          const fullPrompt = `${kf.prompt} | Camera: ${scene.cameraAngle}, ${scene.cameraMovement} | Lighting: ${scene.lightingAndShadows} | Weather: ${scene.weather}`;
          const res = await deps.generateImage(fullPrompt, references, outPath);
          bytes = res.bytes;
        } catch {
          bytes = FALLBACK_PNG;
        }
      }
      fs.writeFileSync(outPath, bytes);
      renderedCount++;
      updatedFrames.push({ ...kf, imagePath: outPath });
    }
    updatedScenes.push({ ...scene, keyframePrompts: updatedFrames });
  }

  return {
    breakdown: {
      ...input.breakdown,
      scenes: updatedScenes,
    },
    renderedCount,
  };
}

export function canStartPart7(part4Approved: boolean, part6Approved: boolean): boolean {
  return Boolean(part4Approved && part6Approved);
}
