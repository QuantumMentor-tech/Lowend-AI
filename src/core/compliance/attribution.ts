import { writeFileSync } from 'node:fs';

export interface AttributionItem {
  kind: 'stock' | 'music' | 'sfx';
  title: string;
  creator: string;
  provider: string;
  license: string;
  url?: string;
}

export const YOUTUBE_AI_DISCLOSURE_TEXT =
  'AI Disclosure: This video contains altered or synthetic media (AI-generated visuals, voice narration, and/or audio) produced with Lowend AI Video.';

export function formatAttributionText(items: readonly AttributionItem[]): string {
  const lines: string[] = [
    '=== Credits & Attribution ===',
    '',
    YOUTUBE_AI_DISCLOSURE_TEXT,
    '',
  ];

  if (items.length === 0) {
    lines.push('No external stock or third-party music credits recorded for this project.');
    return lines.join('\n') + '\n';
  }

  const stock = items.filter((i) => i.kind === 'stock');
  const music = items.filter((i) => i.kind === 'music' || i.kind === 'sfx');

  if (stock.length > 0) {
    lines.push('Stock Media:');
    for (const item of stock) {
      lines.push(
        `- ${item.title} by ${item.creator || 'Unknown'} (${item.provider}, ${item.license})${item.url ? ` — ${item.url}` : ''}`,
      );
    }
    lines.push('');
  }

  if (music.length > 0) {
    lines.push('Music & Sound Effects:');
    for (const item of music) {
      lines.push(
        `- [${item.kind.toUpperCase()}] ${item.title} by ${item.creator || 'Unknown'} (${item.provider}, ${item.license})${item.url ? ` — ${item.url}` : ''}`,
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function exportAttributionFile(items: readonly AttributionItem[], outPath: string): {
  path: string;
  bytes: number;
  text: string;
} {
  const text = formatAttributionText(items);
  const buf = Buffer.from(text, 'utf8');
  writeFileSync(outPath, buf);
  return { path: outPath, bytes: buf.length, text };
}
