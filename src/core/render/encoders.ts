// Hardware encoders when this machine has them, CPU otherwise. Detection is
// injected so the choice is testable without a GPU or FFmpeg.
export interface EncoderChoice {
  name: string;
  hardware: boolean;
  args: string[];
}

const PREFERENCE: { name: string; hardware: boolean; args: string[] }[] = [
  { name: 'h264_nvenc', hardware: true, args: ['-preset', 'p5', '-rc', 'vbr', '-cq', '23', '-b:v', '0'] },
  { name: 'h264_qsv', hardware: true, args: ['-preset', 'veryfast', '-global_quality', '23'] },
  { name: 'h264_amf', hardware: true, args: ['-quality', 'balanced', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '24'] },
  { name: 'h264_videotoolbox', hardware: true, args: ['-b:v', '8M'] },
  { name: 'libx264', hardware: false, args: ['-preset', 'veryfast', '-crf', '20'] },
];

/** encoders: names reported by `ffmpeg -encoders` (or empty when unknown). */
export function pickEncoder(encoders: readonly string[]): EncoderChoice {
  const available = new Set(encoders.map((name) => name.trim()));
  for (const candidate of PREFERENCE) {
    if (available.has(candidate.name)) return { ...candidate, args: [...candidate.args] };
  }
  return { name: 'libx264', hardware: false, args: ['-preset', 'veryfast', '-crf', '20'] };
}

/** Parse the encoder list out of `ffmpeg -encoders` output. */
export function parseEncoders(output: string): string[] {
  const names: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*[VAS][A-Z.]{5}\s+(\S+)/.exec(line);
    if (match) names.push(match[1]);
  }
  return names;
}
