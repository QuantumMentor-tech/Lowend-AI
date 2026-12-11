import { z } from 'zod';
import {
  CAMERA_MOVEMENTS,
  CAMERA_PACINGS,
  CAMERA_SHOT_SIZES,
  CAMERA_STYLES,
  type CameraPresetProposal,
  type CameraStyle,
} from '../../shared/libraries';
import { extractJsonObject } from '../ai/json';

export const CameraPresetProposalSchema = z.object({
  name: z.string().trim().min(2).max(80),
  style: z.enum(CAMERA_STYLES),
  shotSize: z.enum(CAMERA_SHOT_SIZES),
  lensAngle: z.string().trim().min(2).max(80),
  movementPath: z.enum(CAMERA_MOVEMENTS),
  pacing: z.enum(CAMERA_PACINGS),
  description: z.string().trim().min(4).max(300),
  promptSnippet: z.string().trim().min(4).max(300),
  rationale: z.string().trim().min(4).max(300).optional(),
});

export type ValidatedCameraProposal = z.infer<typeof CameraPresetProposalSchema>;

export function parseCameraProposalJson(raw: string): ValidatedCameraProposal {
  const extracted = extractJsonObject(raw);
  const parsed = extracted ?? JSON.parse(raw);
  return CameraPresetProposalSchema.parse(parsed);
}

export interface CameraProposeDeps {
  generate?: (prompt: string) => Promise<{ text: string; provider: string; model: string; costUsd: number }>;
}

/**
 * Ask an LLM (or deterministic fallback if no LLM key is configured) to propose
 * a new camera preset as schema-validated JSON for user approval.
 */
export async function proposeCameraPreset(
  request: { style: CameraStyle; intent: string },
  deps: CameraProposeDeps = {},
): Promise<CameraPresetProposal> {
  const intent = request.intent.trim() || `${request.style} hero moment`;
  const systemPrompt = [
    'Return ONLY a single JSON object matching this exact schema:',
    '{',
    `  "name": string (2-80 chars),`,
    `  "style": ${CAMERA_STYLES.map((s) => `"${s}"`).join(' | ')},`,
    `  "shotSize": ${CAMERA_SHOT_SIZES.map((s) => `"${s}"`).join(' | ')},`,
    `  "lensAngle": string (e.g. "35mm · low-angle"),`,
    `  "movementPath": ${CAMERA_MOVEMENTS.map((s) => `"${s}"`).join(' | ')},`,
    `  "pacing": ${CAMERA_PACINGS.map((s) => `"${s}"`).join(' | ')},`,
    `  "description": string,`,
    `  "promptSnippet": string,`,
    `  "rationale": string`,
    '}',
    `Target style: ${request.style}. Scene intent: ${intent}.`,
  ].join('\n');

  if (deps.generate) {
    try {
      const res = await deps.generate(systemPrompt);
      const validated = parseCameraProposalJson(res.text);
      return {
        preset: {
          name: validated.name,
          style: validated.style,
          shotSize: validated.shotSize,
          lensAngle: validated.lensAngle,
          movementPath: validated.movementPath,
          pacing: validated.pacing,
          description: validated.description,
          promptSnippet: validated.promptSnippet,
          source: 'ai',
          approved: false,
        },
        rationale: validated.rationale ?? `AI-proposed ${validated.style} preset for "${intent}".`,
        provider: res.provider,
        model: res.model,
        costUsd: res.costUsd,
      };
    } catch {
      // Fall through to deterministic validated proposal if model output or key fails.
    }
  }

  // Deterministic schema-validated fallback when no LLM key is present.
  const lower = intent.toLowerCase();
  const shotSize =
    lower.includes('wide') || lower.includes('landscape') || lower.includes('establish')
      ? 'extreme-wide'
      : lower.includes('close') || lower.includes('face') || lower.includes('eye')
        ? 'close-up'
        : 'medium';
  const movementPath =
    lower.includes('orbit') || lower.includes('spin')
      ? 'orbit'
      : lower.includes('chase') || lower.includes('run')
        ? 'dolly-track'
        : lower.includes('reveal') || lower.includes('rise')
          ? 'crane-up'
          : 'push-in';
  const pacing =
    lower.includes('fast') || lower.includes('action') || lower.includes('fight')
      ? 'snappy'
      : lower.includes('calm') || lower.includes('slow')
        ? 'slow'
        : 'dynamic';

  const fallback = CameraPresetProposalSchema.parse({
    name: `${request.style} ${intent.slice(0, 32)}`.trim(),
    style: request.style,
    shotSize,
    lensAngle: shotSize === 'extreme-wide' ? '24mm · low-angle' : shotSize === 'close-up' ? '85mm · eye-level' : '35mm · slight-low',
    movementPath,
    pacing,
    description: `${request.style} camera preset tailored for: ${intent}.`,
    promptSnippet: `${request.style.toLowerCase()} ${shotSize} shot, ${movementPath} camera motion, ${pacing} pacing, ${intent}`,
    rationale: `Generated locally via schema-validated preset planner for "${intent}".`,
  });

  return {
    preset: {
      ...fallback,
      source: 'ai',
      approved: false,
    },
    rationale: fallback.rationale ?? '',
    provider: 'local-planner',
    model: 'deterministic-schema-v1',
    costUsd: 0,
  };
}
