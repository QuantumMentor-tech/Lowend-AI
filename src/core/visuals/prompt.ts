// Prompt construction for stills. One picture can serve several scenes, so the
// base prompt comes from the group's anchor scene and variants add shot language.
import type { PictureVariant, VisualSettings } from '../../shared/visuals';

const STYLE: Record<VisualSettings['aspect'], string> = {
  '16:9': 'cinematic 16:9 widescreen composition',
  '9:16': 'vertical 9:16 composition, subject centred with headroom',
  '1:1': 'square composition',
};

/** The text sent to an image model (or typed into an outside generator). */
export function buildImagePrompt(core: string, settings: VisualSettings): string {
  const subject = core.trim() || 'a quiet cinematic establishing shot';
  return (
    subject +
    '. ' +
    STYLE[settings.aspect] +
    '. Natural light, film still, coherent characters, no text, no watermark, no collage.'
  );
}

export function buildVariantPrompt(core: string, variant: PictureVariant, settings: VisualSettings): string {
  if (variant === 'close') return 'Close-up: ' + buildImagePrompt(core, settings);
  if (variant === 'pan') return 'Wide, room to pan: ' + buildImagePrompt(core, settings);
  return buildImagePrompt(core, settings);
}

/** Text for the "Copy prompt" button (Midjourney / Flux / any outside tool). */
export function copyPromptText(core: string, settings: VisualSettings): string {
  return [
    buildImagePrompt(core, settings),
    '',
    'Negative prompt: text, watermark, logo, blurry, extra limbs, duplicate faces.',
    'Aspect ratio: ' + settings.aspect,
  ].join('\n');
}
