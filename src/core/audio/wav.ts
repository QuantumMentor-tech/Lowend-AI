// WAV helpers. Cloud TTS providers can emit PCM/WAV, so duration can be exact
// and scenes can be concatenated without an external decoder.

export interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataLength: number;
  durationSec: number;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i] ?? 0);
  return out;
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

/** Parse a RIFF/WAVE header. Returns null for anything that is not PCM WAV. */
export function parseWav(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 44) return null;
  if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') return null;

  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataLength = 0;

  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = readU32(bytes, offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      channels = readU16(bytes, body + 2);
      sampleRate = readU32(bytes, body + 4);
      bitsPerSample = readU16(bytes, body + 14);
    } else if (id === 'data') {
      dataOffset = body;
      dataLength = Math.min(size, bytes.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }

  if (!sampleRate || !channels || !bitsPerSample || dataOffset < 0) return null;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  if (!byteRate) return null;
  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataOffset,
    dataLength,
    durationSec: dataLength / byteRate,
  };
}

export function wavDurationSec(bytes: Uint8Array): number | null {
  return parseWav(bytes)?.durationSec ?? null;
}

/** Wrap raw little-endian PCM in a WAV container. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1, bitsPerSample = 16): Uint8Array {
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  header.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, 36 + pcm.length, true);
  header.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  header.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  header.set([0x64, 0x61, 0x74, 0x61], 36); // data
  view.setUint32(40, pcm.length, true);

  const out = new Uint8Array(44 + pcm.length);
  out.set(header, 0);
  out.set(pcm, 44);
  return out;
}

/**
 * Join WAV files that share a format. Returns null when they differ, so the
 * caller keeps the per-segment files instead of producing broken audio.
 */
export function concatWav(parts: Uint8Array[]): Uint8Array | null {
  if (parts.length === 0) return null;
  const infos = parts.map(parseWav);
  if (infos.some((info) => info === null)) return null;
  const first = infos[0] as WavInfo;
  for (const info of infos as WavInfo[]) {
    if (
      info.sampleRate !== first.sampleRate ||
      info.channels !== first.channels ||
      info.bitsPerSample !== first.bitsPerSample
    ) {
      return null;
    }
  }
  const pcmParts = (infos as WavInfo[]).map((info, i) =>
    parts[i].slice(info.dataOffset, info.dataOffset + info.dataLength),
  );
  const total = pcmParts.reduce((n, p) => n + p.length, 0);
  const pcm = new Uint8Array(total);
  let offset = 0;
  for (const part of pcmParts) {
    pcm.set(part, offset);
    offset += part.length;
  }
  return pcmToWav(pcm, first.sampleRate, first.channels, first.bitsPerSample);
}
