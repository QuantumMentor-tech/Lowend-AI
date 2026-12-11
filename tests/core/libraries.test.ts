import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import {
  ConsistencyStore,
  TagCollisionError,
  lintPromptTags,
  rewriteTagInPrompt,
} from '../../src/core/consistency';
import {
  CameraPresetStore,
  mapPresetToVideoModel,
  parseCameraProposalJson,
  proposeCameraPreset,
} from '../../src/core/camera';
import { NovelStore, exportNovelChapter } from '../../src/core/novels';
import { loadCapabilities } from '../../src/core/providers/capabilities';

function makeTempDb() {
  const dir = mkdtempSync(path.join(tmpdir(), 'lowend-lib-'));
  const db = openDatabase(path.join(dir, 'test.db'));
  migrate(db, MIGRATIONS);
  return {
    dir,
    db,
    cleanup() {
      db.close();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        /* best effort */
      }
    },
  };
}

describe('Consistency Library & Tag Linter', () => {
  it('supports all 6 types, rename-safe @tags, collision checks, copy-on-use, versions, and import/export', () => {
    const { db, cleanup } = makeTempDb();
    try {
      const store = new ConsistencyStore(db);

      // Voice + Character with linked voice profile and sheet
      const voice = store.save({
        type: 'voice',
        scope: 'global',
        name: 'Warm Narrator',
        tag: '@warm_narrator',
        prompt: 'Calm warm alto voice',
      });

      const hero = store.save({
        type: 'character',
        scope: 'global',
        name: 'Maya Chen',
        tag: '@maya',
        prompt: 'Jacket with brass buttons',
        sheetPath: '/sheets/maya.png',
        voiceId: voice.id,
        voicePrompt: 'Crisp, determined',
        voiceAudioPath: '/audio/maya_ref.wav',
      });
      expect(hero.tag).toBe('@maya');
      expect(hero.sheetPath).toBe('/sheets/maya.png');
      expect(hero.voiceId).toBe(voice.id);

      // Rename-safe: renaming @maya -> @maya_chen keeps @maya as an alias
      const renamed = store.save({
        id: hero.id,
        type: 'character',
        scope: 'global',
        name: 'Maya Chen',
        tag: '@maya_chen',
        prompt: 'Updated jacket with brass buttons',
      });
      expect(renamed.tag).toBe('@maya_chen');
      expect(renamed.aliases).toContain('@maya');
      expect(renamed.version).toBe(2);

      // Collision check blocks another global entity from taking @maya or @maya_chen
      expect(() =>
        store.save({
          type: 'object',
          scope: 'global',
          name: 'Duplicate',
          tag: '@maya',
          prompt: 'Collision test',
        }),
      ).toThrow(TagCollisionError);

      // Copy-on-use to project with link back
      const copied = store.copyToScope(renamed.id, 'project', 'proj-1');
      expect(copied.scope).toBe('project');
      expect(copied.projectId).toBe('proj-1');
      expect(copied.sourceGlobalId).toBe(renamed.id);
      expect(copied.sourceVersion).toBe(2);

      // Version history & restore
      const versions = store.versions(renamed.id);
      expect(versions.length).toBe(2);
      const restored = store.restoreVersion(renamed.id, 1);
      expect(restored.tag).toBe('@maya');
      expect(restored.version).toBe(3);

      // Export & import bundle
      const bundle = store.exportBundle({ scope: 'global' });
      expect(bundle.entities.length).toBe(2);
      const imported = store.importBundle(bundle, 'project', 'proj-2');
      expect(imported.imported.length).toBe(2);

      // Tag linter detects resolved, alias, and unknown tags + rewrites
      const entities = store.list({ projectId: 'proj-1' });
      const report = lintPromptTags(
        'Scene with @maya and @maya_chen near @unknown_tower',
        entities,
        'proj-1',
      );
      expect(report.unknownTags).toEqual(['@unknown_tower']);
      expect(report.aliasTags).toEqual([{ rawTag: '@maya', canonicalTag: '@maya_chen' }]);
      expect(report.ok).toBe(false);

      const rewritten = rewriteTagInPrompt('Hello @maya and @maya_chen', '@maya', '@maya_chen');
      expect(rewritten).toBe('Hello @maya_chen and @maya_chen');
    } finally {
      cleanup();
    }
  });
});

describe('Camera Angle Library, AI Proposal & Model Mapping', () => {
  it('seeds styles, validates AI JSON proposals, and maps presets to video model capabilities', async () => {
    const { db, cleanup } = makeTempDb();
    try {
      const store = new CameraPresetStore(db);
      const all = store.list();
      expect(all.some((p) => p.style === 'Cinematic')).toBe(true);
      expect(all.some((p) => p.style === 'Cartoon')).toBe(true);
      expect(all.some((p) => p.style === 'Anime')).toBe(true);
      expect(all.some((p) => p.style === 'Donghua')).toBe(true);

      // Search by style and query
      const donghua = store.list({ style: 'Donghua', query: 'xianxia' });
      expect(donghua.length).toBe(1);

      // Schema-validated AI JSON proposal
      const proposal = await proposeCameraPreset({
        style: 'Anime',
        intent: 'rooftop duel orbit',
      });
      expect(proposal.preset.style).toBe('Anime');
      expect(proposal.preset.approved).toBe(false);

      const validFromLlm = parseCameraProposalJson(
        '```json\n{"name":"Sakuga Clash","style":"Anime","shotSize":"medium","lensAngle":"35mm · low-angle","movementPath":"orbit","pacing":"snappy","description":"Fast arc","promptSnippet":"anime orbit"}\n```',
      );
      expect(validFromLlm.name).toBe('Sakuga Clash');

      const saved = store.save({ ...proposal.preset, approved: true });
      expect(saved.approved).toBe(true);

      // Video model capability mapping
      const registry = loadCapabilities(
        path.resolve('resources', 'video_model_capabilities.json'),
      );
      const mapped = mapPresetToVideoModel(saved, 'gemini-omni-1.2-flash', registry, {
        requestedDurationSec: 30,
        requestedAspect: '9:16',
      });
      expect(mapped.provider).toBe('gemini');
      expect(mapped.modelStatus).toBe('verified');
      expect(mapped.clampedLimits.durationSec).toBe(15);
      expect(mapped.clampedLimits.aspect).toBe('16:9');
      expect(mapped.warnings.length).toBeGreaterThanOrEqual(2);
    } finally {
      cleanup();
    }
  });
});

describe('Novel Library & DOCX/PDF/TXT Export', () => {
  it('tracks Project > Season > Chapter versions and exports .docx, .pdf, and .txt', async () => {
    const { dir, db, cleanup } = makeTempDb();
    try {
      const store = new NovelStore(db);
      const ch = store.save({
        projectId: 'p-novel',
        projectTitle: 'Lantern Chronicles',
        seasonNumber: 1,
        chapterNumber: 1,
        title: 'The Lantern Gate',
        text: 'INT. GATE - NIGHT\nThe lantern flickers in the rain.',
        audioPath: '/audio/ch1_v1.wav',
        audioVoice: 'en-US-AriaNeural',
      });
      expect(ch.version).toBe(1);

      const regen = store.save({
        id: ch.id,
        projectId: ch.projectId,
        projectTitle: ch.projectTitle,
        seasonNumber: 1,
        chapterNumber: 1,
        title: 'The Lantern Gate',
        text: 'INT. GATE - NIGHT\nThunder rolls over the bronze gate.',
        audioPath: '/audio/ch1_v2.wav',
        regenerate: true,
      });
      expect(regen.version).toBe(2);

      const history = store.versions(ch.id);
      expect(history.length).toBe(2);
      expect(history[1]!.text).toContain('flickers');
      expect(history[1]!.audioPath).toBe('/audio/ch1_v1.wav');

      const restored = store.restoreVersion(ch.id, 1);
      expect(restored.version).toBe(3);
      expect(restored.text).toContain('flickers');

      // Exports
      const outDir = path.join(dir, 'exports');
      const txtRes = await exportNovelChapter(restored, 'txt', outDir);
      const pdfRes = await exportNovelChapter(restored, 'pdf', outDir);
      const docxRes = await exportNovelChapter(restored, 'docx', outDir);

      expect(readFileSync(txtRes.path, 'utf8')).toContain('The Lantern Gate');
      expect(readFileSync(pdfRes.path).subarray(0, 5).toString('utf8')).toBe('%PDF-');
      expect(readFileSync(docxRes.path).subarray(0, 2).toString('utf8')).toBe('PK');
    } finally {
      cleanup();
    }
  });
});
