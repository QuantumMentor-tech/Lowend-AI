export * from './wav';
export * from './mp3';
export * from './srt';
export * from './whisper';

import { mp3DurationSec } from './mp3';
import { wavDurationSec } from './wav';

/** Duration of an audio buffer, read from its container header. */
export function audioDurationSec(bytes: Uint8Array): number | null {
  return wavDurationSec(bytes) ?? mp3DurationSec(bytes);
}

export function guessAudioMime(bytes: Uint8Array): string {
  if (bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return 'audio/wav';
  }
  if (bytes.length > 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mpeg';
  if (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  return 'application/octet-stream';
}

export function extensionForMime(mime: string): string {
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('ogg')) return 'ogg';
  return 'bin';
}
