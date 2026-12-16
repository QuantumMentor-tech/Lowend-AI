import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SceneBreakdown, SceneBreakdownItem } from '../../shared/director';
import type { CameraPreset, ConsistencyEntity } from '../../shared/libraries';
import { extractJsonObject } from '../ai/json';
import type { CameraPresetStore } from '../camera';
import type { ConsistencyStore } from '../consistency';
import { extractTagsFromPrompt } from '../consistency/linter';
import type { ImageReference } from '../providers/types';
import type { StudioService } from '../studio/service';
import type { DirectorLlmDeps } from './bible';
import { available, inspectImage, readMedia, type ImageDecoder } from './media';

const SceneDialogueLineSchema = z.object({
  character: z.string().trim().min(1),
  line: z.string().trim().min(1),
  emotionalTone: z.string().trim().min(1),
});

const KeyframePromptSchema = z.object({
  slot: z.enum(['start', 'middle', 'end']),
  prompt: z.string().trim().min(4),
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

const AMBIGUOUS_LOCATION = 'Multiple locations mentioned — confirm scene location';

function resolveScenePlace(source: string, places: ConsistencyEntity[]): string | null {
  const handles = new Set(extractTagsFromPrompt(source).map((tag) => tag.normalized));
  const tagged = places.filter((place) => [place.tag, ...place.aliases].some((tag) => handles.has(tag)));
  if (tagged.length === 1) return tagged[0]!.tag;
  if (tagged.length > 1) return AMBIGUOUS_LOCATION;

  // Match whole place names when a scene uses plain prose instead of tags.
  const searchable = (text: string) => ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  const words = searchable(source);
  const named = places.filter((place) => place.name.trim() && words.includes(searchable(place.name)));
  if (named.length === 1) return named[0]!.tag;
  return named.length > 1 ? AMBIGUOUS_LOCATION : null;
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
  const places = deps.consistencyStore
    ?.list({ scope: 'project', projectId: input.projectId, type: 'place' }) ?? [];
  const blocks = input.screenplayText.split(/(?=^##[ \t]*Scene[ \t]+\d+\b)/im).map((block) => block.trim()).filter(Boolean);
  const numberedBlocks = new Map(blocks.flatMap((block) => {
    const heading = /^##\s*Scene\s+(\d+)\b/i.exec(block);
    return heading ? [[Number(heading[1]), block] as const] : [];
  }));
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
        `Preserve each scene's location independently. Declared project places: ${places.map((place) => place.tag).join(', ') || 'none'}.`,
        `Screenplay:\n${input.screenplayText.slice(0, 6000)}`,
      ].join('\n\n');
      const res = await deps.runLlm(prompt);
      const extracted = extractJsonObject(res.text);
      const parsed = SceneBreakdownSchema.parse(extracted ?? JSON.parse(res.text));
      const normalized = parsed.scenes.map((scene) => {
        const source = numberedBlocks.get(scene.sceneIndex);
        const place = (source && resolveScenePlace(source, places)) || scene.place;
        return {
          ...scene,
          place,
          keyframePrompts: place === scene.place && scene.keyframePrompts.length === input.sceneFrameMode
            ? scene.keyframePrompts
            : buildKeyframePromptsForScene(
                place === scene.place ? scene.characterBehavior : (source ?? '').replace(/^.+\r?\n/, '').trim(),
                place,
                scene.lightingAndShadows,
                input.sceneFrameMode,
              ),
        };
      });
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

  const sourceBlocks = numberedBlocks.size ? blocks.filter((block) => /^##\s*Scene\s+\d+\b/i.test(block)) : blocks;

  const scenes: SceneBreakdownItem[] = (sourceBlocks.length ? sourceBlocks : ['Opening scene.']).map((block, idx) => {
    const preset = presets[idx % Math.max(1, presets.length)] ?? defaultPreset;
    const firstLine = block.split(/\r?\n/)[0]?.replace(/^#+\s*/, '').trim() || `Scene ${idx + 1}`;
    const snippet = block.replace(/^#+\s*[^\n]*\n?/, '').trim() || 'Character enters the scene.';

    const place = resolveScenePlace(block, places) || input.defaultPlaceTag || 'Location to be confirmed';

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
      characterBehavior: snippet,
      place,
      lightingAndShadows: 'Warm key light with soft architectural shadows',
      weather: 'Clear evening mist',
      backgroundActivity: 'Background action to be confirmed',
      keyframePrompts: buildKeyframePromptsForScene(
        snippet,
        place,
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
    inspectOnly?: boolean;
    imageModel?: string;
  },
  deps: {
    studioService: StudioService;
    consistencyStore: ConsistencyStore;
    decodeImage?: ImageDecoder;
    generateImage?: (
      prompt: string,
      references: ImageReference[],
      outPath: string,
    ) => Promise<{ bytes: Uint8Array }>;
  },
): Promise<{ breakdown: SceneBreakdown; renderedCount: number }> {
  if (input.breakdown.projectId !== input.projectId) throw new Error('Scene breakdown belongs to another project.');
  if (!input.part4Approved && !input.inspectOnly) {
    throw new Error('Part 4 consistency assets must be approved before rendering keyframes.');
  }

  const state = deps.studioService.state(input.projectId);
  const scenesDir = state?.folder
    ? path.join(state.folder.folderPath, 'Images_and_Consistency', 'Scenes')
    : path.join(process.cwd(), 'Images_and_Consistency', 'Scenes');
  if (!input.inspectOnly) fs.mkdirSync(scenesDir, { recursive: true });

  // Collect approved consistency sheet images as references
  const entities = deps.consistencyStore.list({ scope: 'project', projectId: input.projectId });
  const references: ImageReference[] = [];
  for (const entity of entities) {
    const refPath = entity.sheetPath || entity.images[0];
    const bytes = readMedia(refPath);
    const info = inspectImage(bytes, deps.decodeImage);
    if (bytes && info?.usable) {
      references.push({
        bytes,
        mime: info.mime,
      });
    }
  }

  let renderedCount = 0;
  const updatedScenes: SceneBreakdownItem[] = [];

  for (const scene of input.breakdown.scenes) {
    const updatedFrames: SceneBreakdownItem['keyframePrompts'] = [];
    for (const kf of scene.keyframePrompts) {
      const basePath = path.join(
        scenesDir,
        `scene_${String(scene.sceneIndex).padStart(2, '0')}_${kf.slot}`,
      );
      const legacyPaths = ['png', 'jpg', 'webp'].map((ext) => basePath + '.' + ext);
      const paths = [kf.imagePath, ...legacyPaths];
      const existing = kf.imagePath && inspectImage(readMedia(kf.imagePath), deps.decodeImage)?.usable
        ? kf.imagePath : null;
      if (existing) {
        updatedFrames.push({ ...kf, imagePath: existing, imageStatus: kf.imagePath === existing && available(kf.imageStatus)
          ? kf.imageStatus : { status: 'usable', provenance: 'existing' } });
        renderedCount++;
        continue;
      }
      const placeholder = paths.find((file) => {
        const size = inspectImage(readMedia(file), deps.decodeImage);
        return size && !size.usable;
      });
      let detail = input.inspectOnly ? kf.imageStatus?.detail ?? 'No usable file' : 'No image provider is available.';
      if (!input.inspectOnly && deps.generateImage) {
        try {
          const fullPrompt = `${kf.prompt} | Camera: ${scene.cameraAngle}, ${scene.cameraMovement} | Lighting: ${scene.lightingAndShadows} | Weather: ${scene.weather}`;
          const res = await deps.generateImage(fullPrompt, references, basePath + '.png');
          const info = inspectImage(res.bytes, deps.decodeImage);
          if (!info?.usable) throw new Error('Image provider returned empty or invalid media.');
          let outPath = basePath + '.' + info.extension;
          if (fs.existsSync(outPath)) outPath = basePath + '-' + randomUUID() + '.' + info.extension;
          fs.writeFileSync(outPath, res.bytes, { flag: 'wx' });
          updatedFrames.push({ ...kf, imagePath: outPath, imageStatus: { status: 'usable', provenance: 'generated' } });
          renderedCount++;
          continue;
        } catch (error) {
          detail = error instanceof Error ? error.message : 'Image generation failed.';
        }
      }
      updatedFrames.push({ ...kf, imagePath: placeholder ?? null, imageStatus: {
        status: placeholder ? 'placeholder' : 'failed', provenance: placeholder ? 'existing' : 'none', detail,
      } });
    }
    updatedScenes.push({ ...scene, keyframePrompts: updatedFrames });
  }

  return {
    breakdown: {
      ...input.breakdown,
      approved: input.part4Approved && input.breakdown.approved && updatedScenes.every((scene) => scene.keyframePrompts.every((frame) => available(frame.imageStatus))),
      scenes: updatedScenes,
    },
    renderedCount,
  };
}

export function canStartPart7(part4Approved: boolean, part6Approved: boolean): boolean {
  return Boolean(part4Approved && part6Approved);
}
