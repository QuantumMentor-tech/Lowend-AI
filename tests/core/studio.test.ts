import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { openDatabase } from '../../src/core/db/sqlite';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { StudioStore } from '../../src/core/studio/store';
import { StudioService } from '../../src/core/studio/service';
import { chooseFolderName, renamedFolderName, sanitizeFolderName, studioSubfolders } from '../../src/core/studio/folders';
import { buildContinuityContext, checkContinuity } from '../../src/core/studio/continuity';
import type { StudioSnapshot, StudioSummary } from '../../src/shared/studio';

const dirs: string[] = [];

function setup(): { service: StudioService; store: StudioStore; root: string; db: ReturnType<typeof openDatabase> } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-audit-'));
  dirs.push(root);
  const db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  const store = new StudioStore(db);
  const service = new StudioService({ store, projectsRoot: root, user: 'tester' });
  return { service, store, root, db };
}

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function snapshot(scriptText: string): StudioSnapshot {
  return {
    form: { title: 'The Test', script: scriptText, topic: 'testing', mode: 'single', preset: 'story' },
    project: {
      title: 'The Test',
      thumbnail: '',
      cast: [],
      places: [],
      scenes: [
        { idx: 0, chapter: 'One', narration: 'The lamp went out.', imgPrompt: 'a lamp', dialogue: [] },
        { idx: 1, chapter: 'One', narration: 'Nobody moved.', imgPrompt: 'a room', dialogue: [] },
      ],
    },
    view: 'create',
    focusScene: null,
  };
}

describe('folder architecture', () => {
  it('sanitises illegal and reserved names', () => {
    expect(sanitizeFolderName('A/B:C*D?E"F<G>H|I')).toBe('ABCDEFGHI');
    expect(sanitizeFolderName('CON')).toBe('_CON');
    expect(sanitizeFolderName('  ...  ')).toBe('Untitled title');
    expect(sanitizeFolderName('My film. ')).toBe('My film');
  });

  it('resolves collisions case-insensitively and on rename', () => {
    expect(chooseFolderName('Same', [])).toBe('Same');
    expect(chooseFolderName('Same', ['same'])).toBe('Same (2)');
    expect(chooseFolderName('Same', ['SAME', 'same (2)'])).toBe('Same (3)');
    expect(renamedFolderName('Old', 'Same', ['Same', 'Old'])).toBe('Same (2)');
  });
});

describe('Studio titles', () => {
  it('creates a titled folder tree and a collision-safe second title', () => {
    const { service, root } = setup();
    const first = service.create({ title: 'My Film', type: 'film' });
    const second = service.create({ title: 'My Film', type: 'series' });
    expect(first.folder?.folderName).toBe('My Film');
    expect(second.folder?.folderName).toBe('My Film (2)');
    for (const sub of studioSubfolders()) {
      expect(fs.existsSync(path.join(first.folder!.folderPath, sub))).toBe(true);
    }
    expect(first.folder?.folderPath.startsWith(root)).toBe(true);
  });

  it('renames the folder and keeps the id mapping', () => {
    const { service } = setup();
    const a = service.create({ title: 'Alpha', type: 'film' });
    const b = service.create({ title: 'Beta', type: 'series' });
    const renamed = service.rename(b.projectId, 'Alpha');
    expect(renamed.projectId).toBe(b.projectId);
    expect(renamed.folder?.folderName).toBe('Alpha (2)');
    expect(fs.existsSync(renamed.folder!.folderPath)).toBe(true);
    expect(fs.existsSync(a.folder!.folderPath)).toBe(true);
  });

  it('propagates staleness downstream when an approved part changes', () => {
    const { service } = setup();
    const created = service.create({ title: 'Stale Test', type: 'series', snapshot: snapshot('first') });
    service.approve(created.projectId, 'script');
    service.approve(created.projectId, 'cast');
    service.approve(created.projectId, 'places');
    service.approve(created.projectId, 'storyboard');

    const approved = service.state(created.projectId)!;
    expect(approved.stages.find((entry) => entry.stage === 'script')?.status).toBe('approved');
    expect(approved.stages.find((entry) => entry.stage === 'storyboard')?.status).toBe('approved');

    const edited = service.save({
      projectId: created.projectId,
      snapshot: snapshot('second'),
      stage: 'storyboard',
    });
    expect(edited.stages.find((entry) => entry.stage === 'script')?.status).toBe('stale');
    expect(edited.stages.find((entry) => entry.stage === 'storyboard')?.status).toBe('stale');
    expect(edited.stages.find((entry) => entry.stage === 'build')?.status).toBe('pending');
  });

  it('resumes the exact stage, position and snapshot after restart', () => {
    const { service, root, db } = setup();
    const created = service.create({ title: 'Resume Test', type: 'series', snapshot: snapshot('one') });
    service.save({
      projectId: created.projectId,
      snapshot: { ...snapshot('one'), view: 'music', focusScene: 1 },
      stage: 'music',
      progress: { currentSeason: 1, currentEpisode: 5 },
    });

    const restarted = new StudioService({ store: new StudioStore(db), projectsRoot: root, user: 'tester' });
    const state = restarted.state(created.projectId)!;
    expect(state.stage).toBe('music');
    expect(state.snapshot.view).toBe('music');
    expect(state.snapshot.focusScene).toBe(1);
    expect(state.progress.currentEpisode).toBe(5);
    expect(restarted.list()[0].progressText).toBe('S1 E5 of 8');

    const advanced = restarted.setPosition(created.projectId, {
      completedEpisodes: 4,
      currentEpisode: 5,
    });
    expect(advanced.progress.completedEpisodes).toBe(4);
    expect(advanced.progress.currentEpisode).toBe(5);
  });

  it('regenerates the master DOCX into Basic_Data', async () => {
    const { service } = setup();
    const created = service.create({ title: 'Doc Test', type: 'film', snapshot: snapshot('hello world') });
    const result = await service.regenerateDoc(created.projectId);
    expect(result.ok).toBe(true);
    expect(result.path).toContain('Basic_Data');
    expect(result.path?.endsWith('Doc Test.docx')).toBe(true);
    const buffer = fs.readFileSync(result.path!);
    expect(buffer.subarray(0, 2).toString()).toBe('PK');
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file('word/document.xml')?.async('string');
    expect(xml).toContain('Doc Test');
    expect(xml).toContain('Storyboard');
    expect(xml).toContain('hello world');
  });
});

describe('continuity ledger', () => {
  const summary = (over: Partial<StudioSummary>): StudioSummary => ({
    id: 's1',
    season: 1,
    episode: 1,
    events: ['A'],
    characterStates: [],
    relationshipChanges: [],
    openThreads: [],
    sceneCitations: [],
    approved: true,
    versionHash: 'h',
    updatedAt: 1,
    ...over,
  });

  it('only puts approved summaries into the context', () => {
    const bible = { text: 'The sea is dangerous.', approved: true, versionHash: 'b', updatedAt: 1 };
    const draft = summary({ id: 'draft', approved: false, events: ['draft secret'] });
    const approved = summary({ id: 'ok', season: 1, episode: 2, events: ['approved event'] });
    const context = buildContinuityContext({ bible, summaries: [draft, approved], budgetTokens: 200 });
    expect(context.text).toContain('The sea is dangerous.');
    expect(context.text).toContain('approved event');
    expect(context.text).not.toContain('draft secret');
    expect(context.bibleIncluded).toBe(true);
    expect(context.tokens).toBeGreaterThan(0);
  });

  it('excludes an unapproved bible and flags contradictions', () => {
    const bible = { text: 'secret bible', approved: false, versionHash: 'b', updatedAt: 1 };
    const summaries = [
      summary({ id: 'a', episode: 1, characterStates: [{ character: 'Ana', state: 'dead' }], sceneCitations: [2] }),
      summary({ id: 'b', episode: 2, characterStates: [{ character: 'Ana', state: 'alive' }], sceneCitations: [99] }),
      summary({ id: 'c', episode: 2, events: ['duplicate'] }),
    ];
    const context = buildContinuityContext({ bible, summaries, budgetTokens: 200 });
    expect(context.bibleIncluded).toBe(false);
    expect(context.text).not.toContain('secret bible');

    const issues = checkContinuity({ summaries, sceneIdxs: [0, 1] });
    expect(issues.some((issue) => issue.code === 'dead-alive')).toBe(true);
    expect(issues.some((issue) => issue.code === 'missing-scene')).toBe(true);
    expect(issues.some((issue) => issue.code === 'duplicate-episode')).toBe(true);
  });

  it('requires approval before a summary is usable', () => {
    const { service } = setup();
    const created = service.create({ title: 'Ledger', type: 'series' });
    const saved = service.continuitySaveSummary(created.projectId, {
      season: 1,
      episode: 1,
      events: ['the bridge burns'],
      characterStates: [],
      relationshipChanges: [],
      openThreads: ['who lit the fire?'],
      sceneCitations: [0],
    });
    expect(saved.summaries[0].approved).toBe(false);
    expect(service.continuityContext(created.projectId, 400).text).not.toContain('the bridge burns');

    const approved = service.continuityApproveSummary(created.projectId, saved.summaries[0].id);
    expect(approved.summaries[0].approved).toBe(true);
    expect(service.continuityContext(created.projectId, 400).text).toContain('the bridge burns');
  });
});

