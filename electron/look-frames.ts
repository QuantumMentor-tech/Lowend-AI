// Frame sampling for the "match a reference frame" grade. Electron decodes the
// image (nativeImage) and the pure helper averages the pixels, so the sampling
// rule is unit-testable without Electron or FFmpeg.
import { nativeImage } from 'electron';
import type { GradeSwatch } from '../src/shared/look';
import { averageSwatch } from '../src/core/look/grade';

export interface FrameSample {
  swatch: GradeSwatch;
  width: number;
  height: number;
}

/** Average colour of an image file. Returns null when Electron cannot decode it. */
export function sampleFrameColor(file: string): FrameSample | null {
  try {
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) return null;
    const { width, height } = image.getSize();
    // Downscale first: averaging a 4K frame pixel by pixel is pointless work.
    const small = width > 160 || height > 160 ? image.resize({ width: 160, quality: 'good' }) : image;
    const bitmap = small.toBitmap();
    // Electron's bitmap is BGRA on every platform.
    const swatch = averageSwatch(bitmap, 4, { swapRedBlue: true });
    return swatch ? { swatch, width, height } : null;
  } catch {
    return null;
  }
}

/** A data URL for the panel preview (downscaled once, so IPC stays small). */
export function thumbnailDataUrl(file: string, maxWidth = 640): string | null {
  try {
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) return null;
    const { width } = image.getSize();
    const shrunk = width > maxWidth ? image.resize({ width: maxWidth, quality: 'good' }) : image;
    return shrunk.toDataURL();
  } catch {
    return null;
  }
}
