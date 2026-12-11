/**
 * Generates a minimal, valid PDF 1.4 document containing the Lowend AI Video Quick-Start Guide.
 * Pure TypeScript with zero native dependencies so it works identically in Electron, Node, and tests.
 */
export function buildQuickStartPdfBuffer(appVersion = '0.2.0'): Buffer {
  const lines = [
    `Lowend AI Video v${appVersion} — Quick-Start Guide`,
    '----------------------------------------------------------------',
    '1. Check Your PC (Setup Center)',
    '   - Confirm your data folder location and free disk space.',
    '   - Run the hardware probe to detect CPU, RAM, GPU, and Vulkan.',
    '',
    '2. Choose How to Make Videos',
    '   - Local (Free): CPU/Vulkan llama.cpp + stable-diffusion.cpp + Edge TTS ($0.00).',
    '   - Hybrid: Cloud LLM/keyframes + local TTS & FFmpeg assembly.',
    '   - Cloud: Connect OpenAI, Gemini, ElevenLabs, Runway, or Kling keys.',
    '',
    '3. Try the 1-Minute Sample',
    '   - Load a sample project from Welcome or Help Centre -> Sample Projects.',
    '   - Click Preflight to inspect cost estimates and attached @tags.',
    '   - Render in Preview mode first, then Full 1080p.',
    '',
    '4. Director Studio & Consistency Library',
    '   - Register @character, @place, @building, @object, @tool, and @voice tags.',
    '   - Approve character sheets & voice samples before scene rendering.',
    '',
    '5. Privacy, Consent & Export',
    '   - All projects stay local on your PC by default.',
    '   - Use the Export Disclosure card for YouTube AI-content notices.',
  ];

  const escaped = lines.map((line) =>
    line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'),
  );

  const streamOps: string[] = ['BT', '/F1 11 Tf', '50 750 Td', '15 TL'];
  for (let i = 0; i < escaped.length; i += 1) {
    if (i === 0) {
      streamOps.push(`(${escaped[i]}) Tj`);
    } else {
      streamOps.push(`T* (${escaped[i]}) Tj`);
    }
  }
  streamOps.push('ET');
  const streamText = streamOps.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamText, 'utf8')} >>\nstream\n${streamText}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
