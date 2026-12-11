// Minimal, dependency-free PDF 1.4 writer for exporting Novel chapters.
// Uses standard Type1 Helvetica font with ASCII normalization and line wrapping.

function toPdfAscii(text: string): string {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function escapePdfString(line: string): string {
  return line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLines(text: string, maxChars = 84): string[] {
  const out: string[] = [];
  for (const para of toPdfAscii(text).split(/\r?\n/)) {
    const trimmed = para.trimEnd();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let line = '';
    for (const word of words) {
      if (!line) {
        line = word;
      } else if (line.length + 1 + word.length <= maxChars) {
        line += ' ' + word;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

export function buildPdfBuffer(title: string, subtitle: string, body: string): Buffer {
  const lines = [
    ...wrapLines(title, 70),
    ...wrapLines(subtitle, 84),
    '',
    ...wrapLines(body, 84),
  ];

  const linesPerPage = 44;
  const pages: string[][] = [];
  for (let i = 0; i < Math.max(1, lines.length); i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }

  // Object numbering:
  // 1: Catalog, 2: Pages, 3: Font (Helvetica), then per page: contentObj, pageObj
  const objects: string[] = [];
  const pageIds: number[] = [];

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // placeholder for Pages (2 0 obj)
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  let nextId = 4;
  for (let p = 0; p < pages.length; p++) {
    const pageLines = pages[p]!;
    const contentId = nextId++;
    const pageId = nextId++;
    pageIds.push(pageId);

    const streamLines = ['BT', '/F1 11 Tf', '54 748 Td', '15 TL'];
    for (let i = 0; i < pageLines.length; i++) {
      const escaped = escapePdfString(pageLines[i]!);
      streamLines.push(i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
    }
    streamLines.push('ET');
    const stream = streamLines.join('\n');

    objects.push(
      `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`;

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'utf8')];
  const offsets: number[] = [0];
  let cursor = chunks[0]!.length;

  for (const obj of objects) {
    offsets.push(cursor);
    const buf = Buffer.from(obj, 'utf8');
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}`, '0000000000 65535 f '];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
  }
  const trailer =
    `${xrefLines.join('\n')}\n` +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, 'utf8'));

  return Buffer.concat(chunks);
}
