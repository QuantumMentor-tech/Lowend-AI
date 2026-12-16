import fs from 'node:fs';
import { audioDurationSec, extensionForMime, guessAudioMime } from '../audio';
import type { DirectorMediaStatus } from '../../shared/director';

export type ImageDecoder = (bytes: Uint8Array) => { width: number; height: number };

export function readMedia(file: string | null | undefined): Uint8Array | null {
  if (!file) return null;
  try { return fs.readFileSync(file); } catch { return null; }
}

export function inspectImage(bytes: Uint8Array | null, decode?: ImageDecoder) {
  if (!bytes || bytes.length < 24) return null;
  const buffer = Buffer.from(bytes);
  const png = buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    buffer.subarray(12, 16).toString() === 'IHDR' && buffer.subarray(-8, -4).toString() === 'IEND';
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer.at(-2) === 0xff && buffer.at(-1) === 0xd9;
  const webp = buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!png && !jpeg && !webp) return null;
  const size = decode?.(bytes) ?? (png ? { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) } : null);
  if (!size || size.width < 1 || size.height < 1) return null;
  return { ...size, usable: size.width > 1 && size.height > 1,
    mime: png ? 'image/png' : jpeg ? 'image/jpeg' : 'image/webp',
    extension: png ? 'png' : jpeg ? 'jpg' : 'webp' };
}

export function inspectAudio(bytes: Uint8Array | null) {
  if (!bytes) return null;
  const mime = guessAudioMime(bytes);
  const durationSec = audioDurationSec(bytes);
  if (!durationSec || !Number.isFinite(durationSec) || mime === 'application/octet-stream') return null;
  return { mime, durationSec, extension: extensionForMime(mime) };
}

export function available(status?: DirectorMediaStatus): boolean {
  return status?.status === 'usable' || status?.status === 'user-supplied';
}
