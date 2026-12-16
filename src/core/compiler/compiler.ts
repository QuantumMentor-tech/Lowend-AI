import type {
  AssetPriorityRole,
  AudioStrategy,
  CompiledAssetRef,
  CompiledSubClip,
  DroppedAsset,
  FrameExecutionMode,
  ScenePreflight,
  TagSyntaxMode,
} from '../../shared/compiler';
import type { SceneBreakdown, SceneBreakdownItem } from '../../shared/director';
import type { ConsistencyEntity } from '../../shared/libraries';
import type { VideoCapabilityRegistry, VideoModelCapability } from '../../shared/providers';
import { lintPromptTags } from '../consistency';
import { capabilityFor } from '../providers/capabilities';

export class UnknownTagError extends Error {
  readonly unknownTags: string[];
  readonly ambiguousTags: string[];

  constructor(sceneIndex: number, unknownTags: string[], ambiguousTags: string[]) {
    const parts: string[] = [];
    if (unknownTags.length > 0) parts.push(`unknown tags: ${unknownTags.join(', ')}`);
    if (ambiguousTags.length > 0) parts.push(`ambiguous tags: ${ambiguousTags.join(', ')}`);
    super(`Scene ${sceneIndex} Tag Linter failed (${parts.join('; ')})`);
    this.name = 'UnknownTagError';
    this.unknownTags = unknownTags;
    this.ambiguousTags = ambiguousTags;
  }
}

const PRIORITY_ORDER: Record<AssetPriorityRole, number> = {
  speaking_character: 0,
  main_place: 1,
  key_object: 2,
  tool: 3,
  building: 4,
  style: 5,
};

function isSpeakingCharacter(entity: ConsistencyEntity, speakingNames: Set<string>): boolean {
  if (entity.type !== 'character') return false;
  return (
    speakingNames.has(entity.name.toLowerCase()) ||
    speakingNames.has(entity.tag.toLowerCase()) ||
    speakingNames.has(entity.tag.replace(/^@/, '').toLowerCase())
  );
}

function priorityForEntity(
  entity: ConsistencyEntity,
  speakingNames: Set<string>,
): AssetPriorityRole {
  if (entity.type === 'character') {
    if (isSpeakingCharacter(entity, speakingNames)) {
      return 'speaking_character';
    }
    return 'speaking_character';
  }
  if (entity.type === 'place') return 'main_place';
  if (entity.type === 'object') return 'key_object';
  if (entity.type === 'tool') return 'tool';
  if (entity.type === 'building') return 'building';
  return 'style';
}

function formatModelToken(index1Based: number, syntax: TagSyntaxMode, tag: string): string {
  switch (syntax) {
    case 'bracket_image':
      return `[Image ${index1Based}]`;
    case 'at_image':
      return `@Image${index1Based}`;
    case 'at_element':
      return `@Element${index1Based}`;
    case 'inline_name':
      return tag;
  }
}

function fallbackCapability(modelId: string): VideoModelCapability {
  return {
    id: modelId,
    provider: modelId.startsWith('comfy:') ? 'comfy' : modelId.startsWith('fal') ? 'fal' : 'generic',
    label: modelId,
    verifiedOn: null,
    sources: [],
    status: 'unverified',
    limits: {
      minSeconds: 2,
      maxSeconds: 10,
      aspects: ['16:9'],
      maxResolution: '1080p',
      resolutions: ['720p', '1080p'],
      audio: false,
      imageToVideo: true,
      maxTotalRefs: 3,
      supportedFrameModes: [2],
      supportsMultiKeyframe: false,
      supportsReferenceWithStartEndFrame: false,
      supportsVoiceRef: false,
      supportsLastFrameChaining: false,
      tagSyntax: 'inline_name',
    },
  };
}

export interface CompileSceneOptions {
  projectId: string;
  scene: SceneBreakdownItem;
  sceneFrameMode: 2 | 3;
  entities: readonly ConsistencyEntity[];
  registry: VideoCapabilityRegistry;
  modelId: string;
  requestedDurationSec?: number;
  requestedResolution?: string;
  requestedAspect?: string;
  preferTwoPassOnConflict?: boolean;
}

/**
 * Compile one scene into a model-adapted, preflight-ready request.
 * Enforces Tag Linter validation, selective injection, dual binding,
 * priority trimming, frame-mode conflict resolution, and audio strategy.
 */
export function compileScenePrompt(options: CompileSceneOptions): ScenePreflight {
  const {
    projectId,
    scene,
    sceneFrameMode,
    entities,
    registry,
    modelId,
    preferTwoPassOnConflict = true,
  } = options;

  const cap = capabilityFor(registry, modelId) ?? fallbackCapability(modelId);
  const limits = cap.limits ?? {};
  const tagSyntax: TagSyntaxMode = limits.tagSyntax ?? 'inline_name';
  const warnings: string[] = [];

  if (cap.status === 'deprecated') {
    warnings.push(`Model "${cap.id}" is deprecated (${cap.notes ?? 'avoid for new renders'}).`);
  }

  // 1) Tag Linter validation on all scene prompt fields
  const sceneTextForLint = [
    scene.place,
    scene.characterBehavior,
    scene.lightingAndShadows,
    scene.weather,
    scene.backgroundActivity,
    ...scene.dialogue.map((d) => `${d.character}: ${d.line}`),
    ...scene.keyframePrompts.map((k) => k.prompt),
  ].join('\n');

  const lint = lintPromptTags(sceneTextForLint, entities, projectId);
  if (!lint.ok) {
    throw new UnknownTagError(scene.sceneIndex, lint.unknownTags, lint.ambiguousTags);
  }

  // 2) Selective injection: collect ONLY entities referenced in this scene
  const matchedIds = new Set(
    lint.matches.map((m) => m.entityId).filter((id): id is string => Boolean(id)),
  );
  const speakingNames = new Set(scene.dialogue.map((d) => d.character.toLowerCase()));

  // Also match speaking characters by name if not tagged with @
  for (const e of entities) {
    if (e.type === 'character' && speakingNames.has(e.name.toLowerCase())) {
      matchedIds.add(e.id);
    }
  }

  const candidateEntities = entities
    .filter((e) => matchedIds.has(e.id) && e.type !== 'voice')
    .map((e) => ({
      entity: e,
      priorityRole: priorityForEntity(e, speakingNames),
      speaking: isSpeakingCharacter(e, speakingNames),
    }))
    .sort((a, b) => {
      const roleDiff = PRIORITY_ORDER[a.priorityRole] - PRIORITY_ORDER[b.priorityRole];
      if (roleDiff !== 0) return roleDiff;
      return Number(b.speaking) - Number(a.speaking);
    });

  // 3) Trim by priority against maxRefsByType and maxTotalRefs
  const keyframeSlots = cap.id === 'gemini-omni-1.2-flash'
    ? Math.min(2, scene.keyframePrompts.filter((frame) => frame.imagePath).length) : 0;
  const maxTotal = Math.max(0, (limits.maxTotalRefs ?? 4) - keyframeSlots);
  const maxByType = limits.maxRefsByType ?? {};
  const typeCounts = new Map<string, number>();

  const attachedAssets: CompiledAssetRef[] = [];
  const droppedAssets: DroppedAsset[] = [];
  let attachedImages = 0;

  for (const { entity, priorityRole } of candidateEntities) {
    const imagePath = entity.sheetPath ?? entity.images[0] ?? null;
    const typeLimit = maxByType[entity.type as keyof typeof maxByType];
    const currentTypeCount = typeCounts.get(entity.type) ?? 0;

    if (typeLimit !== undefined && currentTypeCount >= typeLimit) {
      droppedAssets.push({
        entityId: entity.id,
        name: entity.name,
        originalTag: entity.tag,
        type: entity.type,
        priorityRole,
        reason: `Exceeded maxRefsByType for ${entity.type} (${typeLimit})`,
      });
      continue;
    }

    const usesSlot = cap.id !== 'gemini-omni-1.2-flash' || Boolean(imagePath);
    const usedSlots = cap.id === 'gemini-omni-1.2-flash' ? attachedImages : attachedAssets.length;
    if (usesSlot && usedSlots >= maxTotal) {
      droppedAssets.push({
        entityId: entity.id,
        name: entity.name,
        originalTag: entity.tag,
        type: entity.type,
        priorityRole,
        reason: `Exceeded maxTotalRefs (${maxTotal})`,
      });
      continue;
    }

    typeCounts.set(entity.type, currentTypeCount + 1);
    if (imagePath) attachedImages++;
    const idx1 = cap.id === 'gemini-omni-1.2-flash' ? attachedImages : attachedAssets.length + 1;
    const modelToken = cap.id === 'gemini-omni-1.2-flash' && !imagePath
      ? entity.name : formatModelToken(idx1, tagSyntax, entity.tag);

    // 4) Dual binding: visual sheet + voice consistency audio (if model supports voice ref)
    const voiceAudioPath =
      entity.type === 'character' && limits.supportsVoiceRef
        ? (entity.voiceAudioPath ?? null)
        : null;

    attachedAssets.push({
      entityId: entity.id,
      name: entity.name,
      originalTag: entity.tag,
      modelToken,
      type: entity.type,
      priorityRole,
      imagePath,
      voiceAudioPath,
    });
  }

  if (droppedAssets.length > 0) {
    warnings.push(
      `Dropped ${droppedAssets.length} lower-priority asset(s) due to ${cap.id} reference limits.`,
    );
  }

  // Token lookup map (handles canonical tags, aliases, and character names)
  const tokenByKey = new Map<string, string>();
  for (const asset of attachedAssets) {
    tokenByKey.set(asset.originalTag.toLowerCase(), asset.modelToken);
    tokenByKey.set(asset.name.toLowerCase(), asset.modelToken);
    const ent = entities.find((e) => e.id === asset.entityId);
    if (ent) {
      for (const alias of ent.aliases) tokenByKey.set(alias.toLowerCase(), asset.modelToken);
    }
  }

  const replaceTags = (text: string): string => {
    let out = text;
    for (const [key, token] of tokenByKey.entries()) {
      if (key.startsWith('@')) {
        const re = new RegExp(`${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zA-Z0-9_-])`, 'gi');
        out = out.replace(re, token);
      }
    }
    return out;
  };

  // Place each @tag / modelToken immediately before its dialogue, behavior, or motion
  const dialoguePart = scene.dialogue
    .map((d) => {
      const charToken = tokenByKey.get(d.character.toLowerCase()) ?? d.character;
      return `${charToken} (${d.emotionalTone}): "${replaceTags(d.line)}"`;
    })
    .join(' ');

  const primaryCharToken =
    attachedAssets.find((a) => a.type === 'character')?.modelToken ?? '';
  const behaviorPart = primaryCharToken
    ? `${primaryCharToken} ${replaceTags(scene.characterBehavior)}`
    : replaceTags(scene.characterBehavior);

  const compiledPrompt = [
    `[${scene.cameraAngle} · ${scene.cameraMovement}]`,
    `Location: ${replaceTags(scene.place)}.`,
    `Lighting: ${scene.lightingAndShadows}. Weather: ${scene.weather}. Background: ${scene.backgroundActivity}.`,
    behaviorPart,
    dialoguePart,
  ]
    .filter(Boolean)
    .join(' ');

  // 5) Validate duration, resolution, aspect
  let durationSec = options.requestedDurationSec ?? 5;
  if (limits.minSeconds !== undefined && durationSec < limits.minSeconds) {
    warnings.push(`Duration clamped up from ${durationSec}s to ${limits.minSeconds}s.`);
    durationSec = limits.minSeconds;
  }
  if (limits.maxSeconds !== undefined && durationSec > limits.maxSeconds) {
    warnings.push(`Duration clamped down from ${durationSec}s to ${limits.maxSeconds}s.`);
    durationSec = limits.maxSeconds;
  }

  let aspect = options.requestedAspect ?? '16:9';
  if (limits.aspects && limits.aspects.length > 0 && !limits.aspects.includes(aspect)) {
    warnings.push(`Aspect "${aspect}" unsupported; switched to "${limits.aspects[0]}".`);
    aspect = limits.aspects[0]!;
  }

  let resolution = options.requestedResolution ?? limits.maxResolution ?? '1080p';
  if (limits.resolutions && limits.resolutions.length > 0 && !limits.resolutions.includes(resolution)) {
    warnings.push(`Resolution "${resolution}" unsupported; switched to "${limits.resolutions[0]}".`);
    resolution = limits.resolutions[0]!;
  }

  // 6) Resolve frame mode & Reference-vs-Start/End-Frame conflicts
  const hasRefImages = attachedAssets.some((a) => Boolean(a.imagePath));
  const framePaths = scene.keyframePrompts
    .map((k) => k.imagePath)
    .filter((p): p is string => Boolean(p));

  let frameMode: FrameExecutionMode;
  let stitchSubClips = false;
  let subClips: CompiledSubClip[] = [];

  if (sceneFrameMode === 3) {
    if (limits.supportsMultiKeyframe) {
      frameMode = 'multi_keyframe';
      subClips = [
        {
          subClipIndex: 1,
          label: 'Full 3-keyframe clip',
          prompt: compiledPrompt,
          frameSlots: ['start', 'middle', 'end'],
          framePaths: scene.keyframePrompts.map((k) => k.imagePath ?? ''),
          durationSec,
          chainFromPreviousLastFrame: false,
        },
      ];
    } else {
      frameMode = 'split_subclips_and_stitch';
      stitchSubClips = true;
      const halfDur = Math.max(limits.minSeconds ?? 2, Number((durationSec / 2).toFixed(2)));
      subClips = [
        {
          subClipIndex: 1,
          label: 'Sub-clip 1 (start -> middle)',
          prompt: `${compiledPrompt} [Part 1: start to middle]`,
          frameSlots: ['start', 'middle'],
          framePaths: scene.keyframePrompts.slice(0, 2).map((k) => k.imagePath ?? ''),
          durationSec: halfDur,
          chainFromPreviousLastFrame: false,
        },
        {
          subClipIndex: 2,
          label: 'Sub-clip 2 (middle -> end)',
          prompt: `${compiledPrompt} [Part 2: middle to end]`,
          frameSlots: ['middle', 'end'],
          framePaths: scene.keyframePrompts.slice(1, 3).map((k) => k.imagePath ?? ''),
          durationSec: halfDur,
          chainFromPreviousLastFrame: Boolean(limits.supportsLastFrameChaining),
        },
      ];
      warnings.push(
        `${cap.id} does not support 3-frame multi-keyframe; split into 2 sub-clips to stitch.`,
      );
    }
  } else {
    if (hasRefImages && framePaths.length > 0 && !limits.supportsReferenceWithStartEndFrame) {
      if (preferTwoPassOnConflict) {
        frameMode = 'two_pass_first_frame_then_video';
        warnings.push(
          `${cap.id} cannot combine reference sheets with start/end frames; using two-pass (consistent first frame -> video).`,
        );
      } else {
        frameMode = 'references_only';
        warnings.push(
          `${cap.id} cannot combine reference sheets with start/end frames; using references_only.`,
        );
      }
    } else if (framePaths.length >= 2) {
      frameMode = 'start_end_frames';
    } else {
      frameMode = 'references_only';
    }

    subClips = [
      {
        subClipIndex: 1,
        label: 'Scene clip (start -> end)',
        prompt: compiledPrompt,
        frameSlots: ['start', 'end'],
        framePaths,
        durationSec,
        chainFromPreviousLastFrame: false,
      },
    ];
  }

  // 7) Audio strategy
  const hasVoiceRefs = attachedAssets.some((a) => Boolean(a.voiceAudioPath));
  let audioStrategy: AudioStrategy;
  if (limits.audio) {
    audioStrategy = hasVoiceRefs ? 'native_with_reference' : 'native_without_reference';
  } else {
    audioStrategy = 'silent_plus_tts_overlay';
  }

  const estimatedCostUsd = Number((cap.id === 'gemini-omni-1.2-flash'
    ? subClips.reduce((total, clip) => {
        const hasKeyframes = clip.framePaths.filter(Boolean).length > 1;
        return total + Math.min(hasKeyframes ? 10 : 15, Math.max(3, Math.round(clip.durationSec))) * 0.07;
      }, 0)
    : 0.08 * subClips.length).toFixed(4));

  const exactRequestPayload: Record<string, unknown> = {
    model: cap.id,
    provider: cap.provider,
    prompt: compiledPrompt,
    frameMode,
    stitchSubClips,
    durationSec,
    resolution,
    aspect,
    audioStrategy,
    references: attachedAssets.map((a) => ({
      token: a.modelToken,
      type: a.type,
      imagePath: a.imagePath,
      voiceAudioPath: a.voiceAudioPath,
    })),
    subClips,
  };

  return {
    sceneIndex: scene.sceneIndex,
    title: scene.title,
    modelId: cap.id,
    provider: cap.provider,
    tagSyntax,
    compiledPrompt,
    attachedAssets,
    droppedAssets,
    frameMode,
    stitchSubClips,
    subClips,
    audioStrategy,
    durationSec,
    resolution,
    aspect,
    warnings,
    estimatedCostUsd,
    exactRequestPayload,
  };
}

export function compileBreakdownPreflights(options: {
  projectId: string;
  breakdown: SceneBreakdown;
  entities: readonly ConsistencyEntity[];
  registry: VideoCapabilityRegistry;
  modelId: string;
  requestedDurationSec?: number;
  requestedResolution?: string;
  requestedAspect?: string;
  preferTwoPassOnConflict?: boolean;
}): ScenePreflight[] {
  return options.breakdown.scenes.map((scene) =>
    compileScenePrompt({
      projectId: options.projectId,
      scene,
      sceneFrameMode: options.breakdown.sceneFrameMode,
      entities: options.entities,
      registry: options.registry,
      modelId: options.modelId,
      requestedDurationSec: options.requestedDurationSec,
      requestedResolution: options.requestedResolution,
      requestedAspect: options.requestedAspect,
      preferTwoPassOnConflict: options.preferTwoPassOnConflict,
    }),
  );
}
