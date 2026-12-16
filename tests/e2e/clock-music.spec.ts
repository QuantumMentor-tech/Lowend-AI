import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { inspectAudio } from '../../src/core/director/media';
import { pcmToWav } from '../../src/core/audio/wav';
import { CLOCK_SCRIPT } from '../clock-story';
import { launchApp } from './helpers';

const TITLE = 'Mira and Dev restore a brass clock';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAASSURBVBhXY/i/lOE/AwIwMAAAKUMCpG9GwFwAAAAASUVORK5CYII=';
const LEGACY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY/i/lOE/AAbvAqQmCdQ0AAAAAElFTkSuQmCC';

async function openDirector(page: Page) {
  await page.getByTestId('nav-projects').click();
  await page.getByRole('button', { name: 'Director Studio', exact: true }).click();
}

async function openStoryboard(page: Page, projectId: string) {
  await page.getByTestId('nav-projects').click();
  await page.getByRole('button', { name: 'Project library', exact: true }).click();
  await page.getByTestId('studio-resume-' + projectId).click();
  await page.getByTestId('stage-script').click();
  await expect(page.getByRole('textbox', { name: 'Script', exact: true })).toHaveValue(CLOCK_SCRIPT);
  await page.getByTestId('build-storyboard').click();
  await expect(page.getByTestId('storyboard-workbench')).toBeVisible();
}

test('isolated Windows clock story through a persisted, playable Music assignment', async ({}, info) => {
  const ffmpeg = process.env.LOWEND_FFMPEG;
  const canProbe = !!ffmpeg && existsSync(ffmpeg);
  const profile = info.outputPath('profile');
  const fixtureDir = path.join(profile, 'fixtures');
  mkdirSync(fixtureDir, { recursive: true });
  const wav = path.join(fixtureDir, 'Clock tone.wav');
  const png = path.join(fixtureDir, 'Imported clock.png');
  const legacyPng = path.join(fixtureDir, 'Legacy preview.png');
  const misnamedMp3 = path.join(fixtureDir, 'Old voice.wav');
  const pcm = Buffer.alloc(3 * 24_000 * 2);
  for (let frame = 0; frame < pcm.length / 2; frame++) {
    pcm.writeInt16LE(Math.round(4000 * Math.sin(frame * Math.PI * 880 / 24_000)), 2 * frame);
  }
  writeFileSync(wav, pcmToWav(pcm));
  writeFileSync(png, Buffer.from(PNG, 'base64'));
  writeFileSync(legacyPng, Buffer.from(LEGACY_PNG, 'base64'));
  expect(inspectAudio(readFileSync(wav))).toMatchObject({ durationSec: 3, mime: 'audio/wav' });
  if (canProbe) {
    execFileSync(ffmpeg, ['-v', 'error', '-i', wav, '-c:a', 'libmp3lame', '-f', 'mp3', misnamedMp3]);
    expect(inspectAudio(readFileSync(misnamedMp3))?.mime).toBe('audio/mpeg');
  }

  let projectId = '';
  let chosenTrack = '';
  let sizes: { width: number; height: number }[] = [];
  const env = canProbe ? { LOWEND_FFMPEG: ffmpeg } : undefined;
  const first = await launchApp(profile, env);
  try {
    const { app, page } = first;
    // Keep the title's providers offline. Replace only the operating-system picker and
    // keep real IPC, storage, native image decoding, and renderer playback in the test.
    sizes = await app.evaluate(({ nativeImage, dialog }, { wav, png, legacyPng }) => {
      globalThis.fetch = async () => { throw new Error('Network disabled during isolated QA'); };
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [wav] });
      return [png, legacyPng].map((file) => nativeImage.createFromPath(file).getSize());
    }, { wav, png, legacyPng });
    expect(sizes).toEqual([{ width: 2, height: 2 }, { width: 1, height: 1 }]);

    const story = async (title: string) => {
      await page.getByLabel('Project Title').fill(title);
      await page.getByLabel('Story Input Type').selectOption('partial_script');
      await page.getByRole('textbox', { name: 'Story Input (Partial Script)' }).fill(CLOCK_SCRIPT);
      const start = performance.now();
      await page.getByRole('button', { name: 'Generate Story Bible Draft' }).click();
      await expect(page.getByRole('status').filter({ hasText: /Story Bible draft generated/ })).toContainText('Story Bible draft generated.');
      await expect(page.getByRole('button', { name: /Next: Generate Cast/ })).toBeEnabled();
      return Math.round(performance.now() - start);
    };
    await openDirector(page);
    const coldMs = await story(TITLE + ' cold');
    const warmMs = await story(TITLE);
    info.annotations.push({ type: 'timing', description: 'Same offline story-bible fixture: cold ' + coldMs + ' ms, warm ' + warmMs + ' ms' });
    await page.getByRole('button', { name: /Next: Generate Cast/ }).click();
    await expect(page.getByLabel('Character 1 name')).toHaveValue('Mira');
    await expect(page.getByLabel('Character 2 name')).toHaveValue('Dev');
    await page.getByRole('button', { name: 'Approve cast and world' }).click();
    await page.getByRole('button', { name: 'Novelise Episode' }).click();
    await expect(page.getByText('Offline draft from the supplied story scenes.')).toBeVisible();
    await page.getByRole('button', { name: 'Screenplay', exact: true }).click();
    await page.getByRole('button', { name: 'Convert Novel to Screenplay' }).click();
    await expect(page.getByText(/Converted chapter to screenplay/)).toBeVisible();
    await expect(page.locator('pre').filter({ hasText: /Mira repairs a brass clock.*Greenhouse/ })).toBeVisible();
    await expect(page.locator('pre').filter({ hasText: /Dev tests the restored clock.*Platform/ })).toBeVisible();

    projectId = await page.evaluate(async (title) =>
      (await window.lowend!.studio.list()).find((row) => row.title === title)!.projectId, TITLE);
    const media = await page.evaluate(async ({ projectId, png, legacyPng, wav, misnamedMp3, canProbe }) => {
      const api = window.lowend!;
      const rows = await api.consistency.list({ scope: 'project', projectId });
      const character = rows.find((entity) => entity.name === 'Mira')!;
      const place = rows.find((entity) => entity.name === 'Platform')!;
      await api.consistency.save({ ...character, images: [png], voiceAudioPath: canProbe ? misnamedMp3 : wav });
      await api.consistency.save({ ...place, images: [legacyPng] });
      const before = await api.director.generateAssets({ projectId, inspectOnly: true });
      const blocked = await api.director.approveAssets({ projectId, state: before.state! });
      for (const row of rows.filter((entity) => entity.type !== 'voice')) {
        await api.consistency.save({ ...row, images: [png],
          voiceAudioPath: row.type === 'character' ? (canProbe ? misnamedMp3 : wav) : row.voiceAudioPath });
      }
      const repaired = await api.director.generateAssets({ projectId, ttsProvider: 'offline-qa' });
      const approved = await api.director.approveAssets({ projectId, state: repaired.state! });
      return { before, blocked, repaired, approved };
    }, { projectId, png, legacyPng, wav, misnamedMp3, canProbe });
    expect(media.before.state?.items.find((item) => item.name === 'Platform')?.imageStatus?.status).toBe('placeholder');
    if (canProbe) {
      expect(media.before.state?.items.find((item) => item.name === 'Mira')?.voiceStatus?.detail).toContain('does not match');
    }
    expect(media.blocked.ok).toBe(false);
    expect(media.approved.error).toBeUndefined();
    expect(media.approved.state?.approved).toBe(true);
    const voice = media.approved.state!.items.find((item) => item.name === 'Mira')!;
    if (canProbe) {
      expect(path.extname(voice.voiceAudioPath!)).toBe('.mp3');
      expect(voice.voiceAudioDataUrl).toMatch(/^data:audio\/mpeg;base64,/);
      execFileSync(ffmpeg, ['-v', 'error', '-i', voice.voiceAudioPath!, '-f', 'null', '-']);
    }

    await page.evaluate(async ({ projectId, script }) => {
      const api = window.lowend!;
      const state = await api.studio.state(projectId);
      if (!state) throw new Error('Missing Director project');
      await api.studio.save({ projectId, stage: 'script', snapshot: {
        ...state.snapshot, form: { ...state.snapshot.form, script },
      } });
    }, { projectId, script: CLOCK_SCRIPT });

    await openStoryboard(page, projectId);
    await expect(page.getByTestId('prompt-tag-linter')).toContainText('@mira · Mira');
    await expect(page.getByTestId('prompt-tag-linter')).toContainText('@greenhouse · Greenhouse');
    await expect(page.getByTestId('prompt-tag-linter')).not.toContainText(/unknown/i);

    await page.evaluate(async () => {
      const api = window.lowend!;
      const { settings } = await api.settings.get();
      await api.settings.update({ narration: { ...settings.narration, mode: 'per-character', characters: {
        Mira: { provider: 'edge', voice: 'en-US-AriaNeural' },
        Dev: { provider: 'edge', voice: 'en-US-GuyNeural', speed: 1.1 },
      } } });
    });
    await page.getByTestId('stage-voice').click();
    await page.getByTestId('character-voice-Mira').selectOption('');
    await expect.poll(async () => page.evaluate(async () =>
      (await window.lowend!.settings.get()).settings.narration.characters)).toEqual({
      Dev: { provider: 'edge', voice: 'en-US-GuyNeural', speed: 1.1 },
    });

    await page.getByTestId('stage-music').click();
    await page.getByRole('button', { name: 'Import file', exact: true }).click();
    await expect(page.getByTestId('music-message')).toContainText('Clock tone');
    await page.getByTestId('music-source-my_files').click();
    const choice = page.getByTestId('music-track-0');
    await expect(choice.getByRole('option', { name: /Clock tone/ })).toHaveCount(1);
    chosenTrack = (await choice.selectOption({ label: 'Clock tone' }))[0];
    await expect(choice).toHaveValue(chosenTrack);
    await expect(page.getByTestId('stage-music')).toHaveAttribute('data-status', 'in_progress');

    if (canProbe) {
      await page.evaluate(() => {
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          this.addEventListener('timeupdate', () => {
            document.documentElement.dataset.qaAudioTime = String(this.currentTime);
          });
          if (this.src.startsWith('data:audio/mpeg;')) {
            const bytes = Uint8Array.from(atob(this.src.split(',')[1]!), (character) => character.charCodeAt(0));
            const context = new AudioContext();
            void context.decodeAudioData(bytes.buffer).then((buffer) => {
              const channel = buffer.getChannelData(0);
              const peak = channel.subarray(0, 48_000).reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
              document.documentElement.dataset.qaAudioPeak = String(peak);
            }).finally(() => context.close());
          }
          return play.call(this);
        };
      });
      await page.getByTestId('music-preview-0').click();
      await expect(page.getByTestId('music-levels')).toBeVisible();
      await expect.poll(async () => Number(await page.locator('html').getAttribute('data-qa-audio-time'))).toBeGreaterThan(0.25);
      await expect.poll(async () => Number(await page.locator('html').getAttribute('data-qa-audio-peak'))).toBeGreaterThan(0.0001);
    } else {
      info.annotations.push({ type: 'blocked', description: 'FFmpeg path unavailable; real audio playback was skipped.' });
    }

    await page.getByTestId('music-save').click();
    await expect(page.getByTestId('stage-music')).toHaveAttribute('data-status', 'done');
    const screenshot = info.outputPath('clock-music-saved.png');
    await page.screenshot({ path: screenshot });
    await info.attach('clock-music-saved', { path: screenshot, contentType: 'image/png' });
  } finally {
    await first.app.close();
  }

  const reopened = await launchApp(profile, env);
  try {
    const { page } = reopened;
    await openDirector(page);
    await page.getByLabel('Open saved Director media').selectOption(projectId);
    await expect(page.getByText(/Usable sheets .* Approved/)).toBeVisible();
    await openStoryboard(page, projectId);
    await page.getByTestId('stage-voice').click();
    await expect(page.getByTestId('character-voice-Mira')).toHaveValue('');
    await expect(page.getByTestId('character-voice-Dev')).not.toHaveValue('');
    await page.getByTestId('stage-music').click();
    await expect(page.getByTestId('music-track-0')).toHaveValue(chosenTrack);
    await expect(page.getByTestId('stage-music')).toHaveAttribute('data-status', 'done');
    const saved = await page.evaluate((id) => window.lowend!.music.state(id), projectId);
    expect(saved?.plan.settings.source).toBe('my_files');
    expect(saved?.plan.chapters[0]?.trackId).toBe(chosenTrack);
    const tracks = saved!.library.tracks.filter((track) => track.id === chosenTrack);
    expect(tracks).toHaveLength(1);
    expect(readFileSync(tracks[0]!.path!)).toEqual(readFileSync(wav));
    await info.attach('clock-qa-metrics', { contentType: 'application/json',
      body: Buffer.from(JSON.stringify({ sizes, track: chosenTrack, wavDurationSec: 3,
        playbackVerified: canProbe, timings: info.annotations }, null, 2)) });
  } finally {
    await reopened.app.close();
  }
});
