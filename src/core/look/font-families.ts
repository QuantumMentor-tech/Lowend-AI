export interface FontCandidate {
  /** Family name the panel offers. */
  family: string;
  /** File names to look for, in order. */
  files: string[];
}

/**
 * Families the panel offers, with the files they ship as. Every entry is a font
 * that exists on a stock Windows install, with a macOS/Linux fallback. Kept free
 * of Node imports so the renderer can use the same list as the renderer.
 */
export const FONT_CANDIDATES: readonly FontCandidate[] = [
  { family: 'Arial', files: ['arial.ttf', 'Arial.ttf', 'LiberationSans-Regular.ttf', 'DejaVuSans.ttf'] },
  { family: 'Verdana', files: ['verdana.ttf', 'Verdana.ttf', 'DejaVuSans.ttf'] },
  { family: 'Georgia', files: ['georgia.ttf', 'Georgia.ttf', 'DejaVuSerif.ttf'] },
  { family: 'Tahoma', files: ['tahoma.ttf', 'Tahoma.ttf', 'DejaVuSans.ttf'] },
  { family: 'Trebuchet MS', files: ['trebuc.ttf', 'Trebuchet MS.ttf', 'DejaVuSans.ttf'] },
  { family: 'Impact', files: ['impact.ttf', 'Impact.ttf', 'DejaVuSans-Bold.ttf'] },
  { family: 'Courier New', files: ['cour.ttf', 'Courier New.ttf', 'DejaVuSansMono.ttf'] },
];

export function candidatesFor(family: string): string[] {
  const wanted = (family ?? '').trim().toLowerCase();
  const found = FONT_CANDIDATES.find((entry) => entry.family.toLowerCase() === wanted);
  return found ? [...found.files] : ['arial.ttf', 'Arial.ttf', 'DejaVuSans.ttf'];
}
