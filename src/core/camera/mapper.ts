import type {
  CameraMovementPath,
  CameraPacing,
  CameraPreset,
  VideoCameraControlMapping,
} from '../../shared/libraries';
import type { VideoCapabilityRegistry } from '../../shared/providers';
import type { CameraMove } from '../../shared/visuals';
import { capabilityFor } from '../providers/capabilities';

function movementToFfmpegMove(path: CameraMovementPath): CameraMove {
  switch (path) {
    case 'push-in':
      return 'zoom-in';
    case 'pull-out':
      return 'zoom-out';
    case 'pan-left':
    case 'whip-pan':
      return 'pan-left';
    case 'pan-right':
    case 'dolly-track':
    case 'orbit':
      return 'pan-right';
    case 'crane-up':
    case 'tilt-up':
      return 'drift-up';
    case 'crane-down':
    case 'tilt-down':
      return 'drift-down';
    default:
      return 'zoom-in';
  }
}

function pacingToSpeed(pacing: CameraPacing): number {
  switch (pacing) {
    case 'slow':
      return 0.25;
    case 'measured':
      return 0.45;
    case 'dynamic':
      return 0.65;
    case 'snappy':
      return 0.85;
    case 'frenetic':
      return 1.0;
  }
}

function movementToVector(path: CameraMovementPath, speed: number): {
  pan: number;
  tilt: number;
  zoom: number;
  roll: number;
} {
  switch (path) {
    case 'push-in':
      return { pan: 0, tilt: 0, zoom: speed, roll: 0 };
    case 'pull-out':
      return { pan: 0, tilt: 0, zoom: -speed, roll: 0 };
    case 'pan-left':
      return { pan: -speed, tilt: 0, zoom: 0, roll: 0 };
    case 'pan-right':
      return { pan: speed, tilt: 0, zoom: 0, roll: 0 };
    case 'whip-pan':
      return { pan: Math.min(1, speed * 1.2), tilt: 0, zoom: 0, roll: 0 };
    case 'tilt-up':
    case 'crane-up':
      return { pan: 0, tilt: speed, zoom: 0, roll: 0 };
    case 'tilt-down':
    case 'crane-down':
      return { pan: 0, tilt: -speed, zoom: 0, roll: 0 };
    case 'orbit':
      return { pan: speed, tilt: 0, zoom: 0.15, roll: 0 };
    case 'dolly-track':
      return { pan: speed * 0.7, tilt: 0, zoom: speed * 0.3, roll: 0 };
    case 'handheld':
      return { pan: 0.1, tilt: 0.1, zoom: 0.05, roll: 0.1 };
    default:
      return { pan: 0, tilt: 0, zoom: 0, roll: 0 };
  }
}

export interface MapCameraOptions {
  requestedDurationSec?: number;
  requestedAspect?: string;
}

/**
 * Convert a CameraPreset into the selected video model's camera control payload
 * using the verified `VideoCapabilityRegistry`.
 */
export function mapPresetToVideoModel(
  preset: CameraPreset,
  modelId: string,
  registry: VideoCapabilityRegistry,
  options: MapCameraOptions = {},
): VideoCameraControlMapping {
  const cap = capabilityFor(registry, modelId);
  const warnings: string[] = [];
  const speed = pacingToSpeed(preset.pacing);
  const vector = movementToVector(preset.movementPath, speed);
  const ffmpegFallbackMove = movementToFfmpegMove(preset.movementPath);

  if (cap?.status === 'deprecated') {
    warnings.push(`Model "${cap.id}" is deprecated (${cap.notes ?? 'do not route new work here'}).`);
  } else if (!cap) {
    warnings.push(`No verified capability record for "${modelId}"; using generic prompt + vector controls.`);
  }

  // Clamp duration & aspect against capability limits if available
  let durationSec = options.requestedDurationSec;
  if (durationSec !== undefined && cap?.limits) {
    if (cap.limits.minSeconds !== undefined && durationSec < cap.limits.minSeconds) {
      warnings.push(`Duration clamped up to model minimum (${cap.limits.minSeconds}s).`);
      durationSec = cap.limits.minSeconds;
    }
    if (cap.limits.maxSeconds !== undefined && durationSec > cap.limits.maxSeconds) {
      warnings.push(`Duration clamped down to model maximum (${cap.limits.maxSeconds}s).`);
      durationSec = cap.limits.maxSeconds;
    }
  }

  let aspect = options.requestedAspect;
  if (aspect && cap?.limits?.aspects && cap.limits.aspects.length > 0 && !cap.limits.aspects.includes(aspect)) {
    const fallbackAspect = cap.limits.aspects[0];
    warnings.push(`Aspect "${aspect}" unsupported by ${cap.id}; mapped to "${fallbackAspect}".`);
    aspect = fallbackAspect;
  }

  const provider = cap?.provider ?? (modelId.startsWith('comfy:') ? 'comfy' : modelId.startsWith('fal') ? 'fal' : 'generic');
  const promptText = `${preset.promptSnippet} (${preset.shotSize}, ${preset.lensAngle}, ${preset.movementPath}, ${preset.pacing} pacing)`;

  let cameraControls: Record<string, unknown>;
  if (provider === 'gemini') {
    cameraControls = {
      mode: 'interactions-prompt-camera',
      cameraDirective: `${preset.shotSize} shot, ${preset.lensAngle}, ${preset.movementPath} (${preset.pacing})`,
      aspectRatio: aspect ?? cap?.limits?.aspects?.[0] ?? '16:9',
      durationSeconds: durationSec ?? cap?.limits?.maxSeconds ?? 8,
      audio: cap?.limits?.audio ?? true,
    };
  } else if (provider === 'comfy') {
    cameraControls = {
      mode: 'comfy-motion-lora',
      motionType: preset.movementPath,
      motionStrength: speed,
      zoompanFallback: ffmpegFallbackMove,
      cameraVector: vector,
    };
  } else {
    cameraControls = {
      mode: 'structured-camera-control',
      shot_size: preset.shotSize,
      lens_angle: preset.lensAngle,
      movement: preset.movementPath,
      speed,
      camera_vector: vector,
      aspect_ratio: aspect ?? '16:9',
      duration_seconds: durationSec ?? 5,
    };
  }

  return {
    presetId: preset.id,
    presetName: preset.name,
    modelId,
    provider,
    modelStatus: cap?.status ?? 'unknown',
    cameraControls,
    promptText,
    ffmpegFallbackMove,
    clampedLimits: {
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(aspect !== undefined ? { aspect } : {}),
    },
    warnings,
  };
}
