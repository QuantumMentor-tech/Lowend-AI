import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import type { NovelChapter, NovelExportFormat, NovelExportResult } from '../../shared/libraries';
import { buildPdfBuffer } from './pdf';

function safeFileName(raw: string): string {
  return raw.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'chapter';
}

export async function exportNovelChapter(
  chapter: NovelChapter,
  format: NovelExportFormat,
  outDir: string,
): Promise<NovelExportResult> {
  mkdirSync(outDir, { recursive: true });
  const baseName = `${safeFileName(chapter.projectTitle)}_S${chapter.seasonNumber}E${chapter.chapterNumber}_${safeFileName(chapter.title)}`;
  const filePath = join(outDir, `${baseName}.${format}`);
  const subtitle = `${chapter.projectTitle} · Season ${chapter.seasonNumber}, Chapter/Episode ${chapter.chapterNumber} (v${chapter.version})`;

  if (format === 'txt') {
    const content = `${chapter.title}\n${subtitle}\n${'='.repeat(40)}\n\n${chapter.text}\n`;
    const buf = Buffer.from(content, 'utf8');
    writeFileSync(filePath, buf);
    return { path: filePath, format, bytes: buf.length };
  }

  if (format === 'pdf') {
    const buf = buildPdfBuffer(chapter.title, subtitle, chapter.text);
    writeFileSync(filePath, buf);
    return { path: filePath, format, bytes: buf.length };
  }

  // .docx via maintained `docx` package
  const paragraphs = [
    new Paragraph({
      text: chapter.title,
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      children: [new TextRun({ text: subtitle, italics: true, size: 20 })],
    }),
    ...chapter.text.split(/\r?\n/).map(
      (line) =>
        new Paragraph({
          children: [new TextRun({ text: line, size: 24 })],
        }),
    ),
  ];

  const doc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });
  const buf = await Packer.toBuffer(doc);
  writeFileSync(filePath, buf);
  return { path: filePath, format, bytes: buf.length };
}
