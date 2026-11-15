// Pacing decides how many pictures a project needs and which scene uses which
// picture. This module owns the two hard guarantees:
//   1. a scene with its own [IMG:] always anchors its own picture;
//   2. every scene ends up mapped to a real picture.
import type {
  CameraMove,
  GroupedScene,
  Pacing,
  PictureGroup,
  PictureVariant,
  VisualPlan,
  VisualSceneInput,
  VisualSettings,
} from '../../shared/visuals';
import { cameraForScene } from './camera';

/** How many scenes one picture can cover. */
export const PACING_SCENES: Record<Pacing, number> = { fast: 1, normal: 2, calm: 3 };

const VARIANT_ORDER: PictureVariant[] = ['wide', 'close', 'pan'];

function hasOwnPrompt(scene: VisualSceneInput): boolean {
  return Boolean(scene.imgPrompt && scene.imgPrompt.trim());
}

/** The picture prompt for a group: its anchor scene's [IMG:] or narration. */
function promptFor(scene: VisualSceneInput): string {
  if (hasOwnPrompt(scene)) return scene.imgPrompt.trim();
  const narration = (scene.narration ?? '').trim();
  return narration;
}

export function planVisuals(scenes: VisualSceneInput[], settings: VisualSettings): VisualPlan {
  const cover = PACING_SCENES[settings.pacing] ?? 1;
  const groups: PictureGroup[] = [];
  const sceneMap: VisualPlan['sceneMap'] = {};

  const ordered = [...scenes].sort((a, b) => a.idx - b.idx);
  let current: PictureGroup | null = null;

  for (const scene of ordered) {
    const own = hasOwnPrompt(scene);
    const full = current !== null && current.scenes.length >= cover;
    // An [IMG:] scene always starts a fresh picture; a full group also starts one.
    if (!current || full || own) {
      current = {
        index: groups.length,
        scenes: [],
        prompt: promptFor(scene),
        ownPrompt: own,
      };
      groups.push(current);
    }

    const variant = VARIANT_ORDER[Math.min(current.scenes.length, 2)] ?? 'wide';
    const mood = scene.mood ?? settings.mood;
    const camera: CameraMove = cameraForScene(mood, variant);

    const grouped: GroupedScene = { idx: scene.idx, variant, camera };
    current.scenes.push(grouped);
    sceneMap[scene.idx] = { group: current.index, variant, camera };
  }

  // Guarantee: nothing can be left without a picture. If the input was empty the
  // plan is empty; otherwise every scene index appears in sceneMap.
  for (const scene of ordered) {
    if (!sceneMap[scene.idx]) {
      const group: PictureGroup = {
        index: groups.length,
        scenes: [{ idx: scene.idx, variant: 'wide', camera: cameraForScene(settings.mood, 'wide') }],
        prompt: promptFor(scene),
        ownPrompt: hasOwnPrompt(scene),
      };
      groups.push(group);
      sceneMap[scene.idx] = { group: group.index, variant: 'wide', camera: group.scenes[0].camera };
    }
  }

  return { groups, pictureCount: groups.length, sceneMap };
}

/** Prompt for one picture, with the close-up/pan variants of the same picture. */
export function promptForVariant(prompt: string, variant: PictureVariant): string {
  const base = prompt.trim();
  if (variant === 'close') {
    return 'Close-up detail shot, shallow depth of field, of the same subject: ' + base;
  }
  if (variant === 'pan') {
    return 'Wide establishing shot with room to pan, of the same subject: ' + base;
  }
  return base;
}
