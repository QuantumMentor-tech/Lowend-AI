import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkPromptContentGuard,
  collectNoticeEntries,
  exportAttributionFile,
  formatAttributionText,
  formatThirdPartyNotices,
  translateProviderPolicyError,
  YOUTUBE_AI_DISCLOSURE_TEXT,
} from '../../src/core/compliance';
import { httpError } from '../../src/core/providers/errors';

describe('compliance core', () => {
  it('flags real people and copyrighted characters in prompts', () => {
    const clean = checkPromptContentGuard('A detective walks through a neon alley in the rain.');
    expect(clean.flagged).toBe(false);
    expect(clean.warnings).toHaveLength(0);

    const flagged = checkPromptContentGuard('Spider-Man talking with Elon Musk in a cafe');
    expect(flagged.flagged).toBe(true);
    expect(flagged.warnings.map((w) => w.category)).toEqual(
      expect.arrayContaining(['real_person', 'copyrighted_character']),
    );
  });

  it('translates provider policy errors into plain language', () => {
    const msg = translateProviderPolicyError('Request rejected due to safety_policy violation', 'Runway');
    expect(msg).toContain('Runway');
    expect(msg.toLowerCase()).toContain('safety');

    const err = httpError('OpenAI', 400, JSON.stringify({ error: { message: 'content policy blocked: celebrity likeness' } }));
    expect(err.code).toBe('content_policy');
    expect(err.message).toContain('OpenAI');
    expect(err.message.toLowerCase()).toContain("real person's likeness");
  });

  it('formats and exports stock & music attribution files with YouTube AI disclosure', () => {
    const text = formatAttributionText([
      {
        kind: 'music',
        title: 'Midnight Rain',
        creator: 'A. Composer',
        provider: 'FreeMusicArchive',
        license: 'CC-BY-4.0',
        url: 'https://example.test/music',
      },
    ]);
    expect(text).toContain(YOUTUBE_AI_DISCLOSURE_TEXT);
    expect(text).toContain('Midnight Rain');
    expect(text).toContain('CC-BY-4.0');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-attr-'));
    const outPath = path.join(tmpDir, 'ATTRIBUTION.txt');
    const res = exportAttributionFile(
      [{ kind: 'stock', title: 'City Skyline', creator: 'Studio X', provider: 'Pexels', license: 'Pexels License' }],
      outPath,
    );
    expect(res.bytes).toBeGreaterThan(0);
    expect(fs.readFileSync(outPath, 'utf8')).toContain('City Skyline');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('collects third-party notices from package.json, catalog, and bundled assets', () => {
    const root = path.resolve(__dirname, '../..');
    const entries = collectNoticeEntries(root);
    expect(entries.some((e) => e.category === 'library')).toBe(true);
    expect(entries.some((e) => e.category === 'model')).toBe(true);
    expect(entries.some((e) => e.category === 'bundled_asset')).toBe(true);

    const formatted = formatThirdPartyNotices(entries);
    expect(formatted).toContain('THIRD-PARTY NOTICES');
    expect(fs.existsSync(path.join(root, 'resources', 'THIRD_PARTY_NOTICES.txt'))).toBe(true);
  });
});
