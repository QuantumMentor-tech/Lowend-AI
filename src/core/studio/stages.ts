// The eight-part stage graph: which artifact each part owns, its content hash,
// explicit approvals, and how editing an approved part stalls downstream parts.
import { createHash } from 'node:crypto';
import {
  STUDIO_STAGE_ORDER,
  type StudioApproval,
  type StudioSnapshot,
  type StudioStage,
  type StudioStageStatus,
  type StudioStageView,
} from '../../shared/studio';

/** JSON with sorted keys, so equal content always hashes the same. */
export function canonicalJson(value: unknown): string {
  const walk = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === 'object') {
      const obj = input as Record<string, unknown>;
      return Object.keys(obj)
        .sort()
        .reduce<Record<string, unknown>>((out, key) => {
          if (obj[key] !== undefined) out[key] = walk(obj[key]);
          return out;
        }, {});
    }
    return input;
  };
  return JSON.stringify(walk(value ?? null));
}

export function hashArtifact(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

interface LooseScene {
  idx?: number;
  narration?: string;
  dialogue?: unknown;
  chapter?: string;
}

function scenesOf(snapshot: StudioSnapshot): LooseScene[] {
  const project = snapshot.project as { scenes?: unknown } | null | undefined;
  return Array.isArray(project?.scenes) ? (project?.scenes as LooseScene[]) : [];
}

/** The part of the title that a stage is responsible for. */
export function artifactForStage(snapshot: StudioSnapshot, stage: StudioStage): unknown {
  const project = (snapshot.project ?? {}) as { cast?: unknown; places?: unknown; scenes?: unknown };
  const scenes = scenesOf(snapshot);
  switch (stage) {
    case 'script':
      return {
        form: {
          title: snapshot.form?.title,
          script: snapshot.form?.script,
          topic: snapshot.form?.topic,
          mode: snapshot.form?.mode,
          preset: snapshot.form?.preset,
        },
        lyrics: snapshot.lyrics,
      };
    case 'cast':
      return project.cast ?? [];
    case 'places':
      return project.places ?? [];
    case 'storyboard':
      return scenes;
    case 'voice':
      return {
        narration: snapshot.narration ?? null,
        scenes: scenes.map((scene) => ({
          idx: scene.idx,
          narration: scene.narration,
          dialogue: scene.dialogue,
        })),
      };
    case 'look':
      return { look: snapshot.look ?? null, myStyleId: snapshot.myStyleId ?? null };
    case 'music':
      return {
        music: snapshot.music ?? null,
        chapters: scenes.map((scene) => ({ idx: scene.idx, chapter: scene.chapter })),
      };
    case 'build':
    default:
      return snapshot;
  }
}

export function hashForStage(snapshot: StudioSnapshot, stage: StudioStage): string {
  return hashArtifact(artifactForStage(snapshot, stage));
}

export function latestApprovals(approvals: readonly StudioApproval[]): Map<StudioStage, StudioApproval> {
  const latest = new Map<StudioStage, StudioApproval>();
  for (const approval of approvals) {
    const current = latest.get(approval.stage);
    if (!current || approval.time >= current.time) latest.set(approval.stage, approval);
  }
  return latest;
}

/**
 * Approval state for every stage. A stage is approved only when its newest
 * approval matches the current artifact hash and nothing upstream is stale.
 */
export function stageViews(snapshot: StudioSnapshot, approvals: readonly StudioApproval[]): StudioStageView[] {
  const latest = latestApprovals(approvals);
  let upstreamBroken = false;
  return STUDIO_STAGE_ORDER.map((stage) => {
    const approval = latest.get(stage);
    const hash = hashForStage(snapshot, stage);
    const own = Boolean(approval && !approval.stale && approval.versionHash === hash);
    const status: StudioStageStatus = !approval ? 'pending' : own && !upstreamBroken ? 'approved' : 'stale';
    if (status !== 'approved') upstreamBroken = true;
    return {
      stage,
      status,
      approvedAt: approval?.time ?? null,
      approvedBy: approval?.user ?? null,
      versionHash: approval?.versionHash ?? null,
    };
  });
}

/** Stages whose persisted approvals are now stale (own hash or upstream). */
export function staleStages(snapshot: StudioSnapshot, approvals: readonly StudioApproval[]): StudioStage[] {
  return stageViews(snapshot, approvals)
    .filter((entry) => entry.status === 'stale')
    .map((entry) => entry.stage);
}

export function nextStageAfter(stage: StudioStage): StudioStage | null {
  const index = STUDIO_STAGE_ORDER.indexOf(stage);
  return index >= 0 && index < STUDIO_STAGE_ORDER.length - 1 ? STUDIO_STAGE_ORDER[index + 1] : null;
}

export function isStudioStage(value: unknown): value is StudioStage {
  return typeof value === 'string' && (STUDIO_STAGE_ORDER as readonly string[]).includes(value);
}
