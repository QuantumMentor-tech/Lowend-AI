import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { JobInfo, JobStepInfo, LowendApi } from '../../src/shared/types';
import { installBackend, makeJob, type Backend } from './mock-backend';

const SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = old keeper]',
  '[IMG: a lighthouse in fog]',
  'The lamp went out.',
  '# Chapter 2',
  'Nobody moved.',
  '# Chapter 3',
  'Morning came.',
].join('\n');

let backend: Backend;

beforeEach(() => {
  backend = installBackend();
  document.documentElement.classList.add('dark');
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

async function buildStoryboard(): Promise<void> {
  render(<App />);
  await screen.findByLabelText('Script');
  fireEvent.change(screen.getByLabelText('Script'), { target: { value: SCRIPT } });
  const build = screen.getByTestId('build-storyboard');
  await waitFor(() => expect(build).not.toBeDisabled());
  fireEvent.click(build);
  await screen.findAllByTestId('scene-card');
  await screen.findByTestId('build-preflight');
}

function renderJob(steps: JobStepInfo[], overrides: Partial<JobInfo> = {}): JobInfo {
  return makeJob({
    id: 'job-render-1',
    kind: 'render.build',
    title: 'Build everything',
    completedSteps: steps.filter((step) => step.status === 'done').length,
    progress: 55,
    steps,
    params: { preview: false, mode: 'full', scenes: [] },
    ...overrides,
  });
}

function step(
  index: number,
  key: string,
  status: 'pending' | 'running' | 'done' | 'failed',
  error: string | null = null,
): JobStepInfo {
  return {
    index,
    key,
    title: key,
    status,
    attempts: status === 'pending' ? 0 : 1,
    durationMs: status === 'done' ? 1000 : null,
    error,
    cached: false,
  };
}

describe('build stage', () => {
  it('shows the encoder, the pre-flight checklist and the three modes', async () => {
    await buildStoryboard();

    const encoder = await screen.findByTestId('render-encoder');
    expect(encoder).not.toBeVisible();
    fireEvent.click(screen.getByText('Encoding details', { selector: 'summary' }));
    expect(encoder).toBeVisible();
    expect(encoder).toHaveTextContent('libx264');
    expect(screen.getByTestId('build-check-script')).toHaveAttribute('data-status', 'pass');
    expect(screen.getByTestId('build-check-estimate')).toHaveAttribute('data-status', 'pass');
    expect(screen.getByTestId('build-mode-preview')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('build-mode-full')).toBeInTheDocument();
    expect(screen.getByTestId('build-mode-changed')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('build-start')).toBeEnabled());
    expect(backend.api.render.probe).toHaveBeenCalled();
    expect(backend.api.render.preflight).toHaveBeenCalled();
  });

  it('queues a preview with the chosen shape, crossfade and captions', async () => {
    await buildStoryboard();
    await waitFor(() => expect(screen.getByTestId('build-start')).toBeEnabled());

    fireEvent.change(screen.getByTestId('build-output-aspect'), { target: { value: '9:16' } });
    fireEvent.change(screen.getByTestId('render-crossfade'), { target: { value: '1.2' } });
    fireEvent.click(screen.getByTestId('render-burn-captions'));
    fireEvent.click(screen.getByTestId('build-start'));

    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalledTimes(1));
    expect(backend.api.render.start).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'preview',
        preview: true,
        crossfadeSec: 1.2,
        burnCaptions: false,
        output: expect.objectContaining({ aspect: '9:16' }),
        scenes: expect.arrayContaining([expect.objectContaining({ idx: 0 })]),
      }),
    );
    expect(await screen.findByTestId('render-message')).toHaveTextContent('Queued the preview build');
  });

  it('queues a full build and a changed rebuild from the mode cards', async () => {
    await buildStoryboard();
    await waitFor(() => expect(screen.getByTestId('build-start')).toBeEnabled());

    fireEvent.click(screen.getByTestId('build-mode-full'));
    fireEvent.click(screen.getByTestId('build-start'));
    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalledTimes(1));
    expect(backend.api.render.start).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'full', preview: false }));

    fireEvent.click(screen.getByTestId('build-mode-changed'));
    fireEvent.click(screen.getByTestId('build-start'));
    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalledTimes(2));
    expect(backend.api.render.start).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'changed', preview: false }));
  });

  it('passes the optional spending cap', async () => {
    await buildStoryboard();
    await waitFor(() => expect(screen.getByTestId('build-start')).toBeEnabled());
    fireEvent.change(screen.getByTestId('build-spend-cap'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByTestId('build-start'));
    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalled());
    expect(backend.api.render.start).toHaveBeenLastCalledWith(expect.objectContaining({ spendingCapUsd: 2.5 }));
  });

  it('follows the build with stages, scene squares, an ETA and pause controls', async () => {
    await buildStoryboard();
    const steps = [
      step(0, 'voice-0', 'done'),
      step(1, 'voice-1', 'done'),
      step(2, 'voice-2', 'running'),
      step(3, 'picture-0', 'done'),
      step(4, 'timeline', 'pending'),
      step(5, 'render', 'pending'),
      step(6, 'export', 'pending'),
    ];
    backend.emitJob({ type: 'job-updated', job: renderJob(steps), at: Date.now() });

    const bar = await screen.findByTestId('render-progress');
    expect(bar).toHaveAttribute('data-progress', '55');
    expect(screen.getByTestId('build-stage-voice')).toHaveAttribute('data-state', 'running');
    expect(screen.getByTestId('build-stage-render')).toHaveAttribute('data-state', 'pending');
    expect(screen.getByTestId('build-scene-0')).toHaveAttribute('data-state', 'done');
    expect(screen.getByTestId('build-scene-2')).toHaveAttribute('data-state', 'running');
    expect(screen.getByTestId('build-log')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('render-pause'));
    await waitFor(() => expect(backend.api.jobs.pause).toHaveBeenCalledWith('job-render-1'));
  });

  it('offers Retry, Switch provider and Use placeholder for failed scenes', async () => {
    await buildStoryboard();
    const steps = [
      step(0, 'voice-0', 'done'),
      step(1, 'voice-1', 'failed', 'voice offline'),
      step(2, 'picture-0', 'done'),
      step(3, 'timeline', 'done'),
      step(4, 'render', 'done'),
      step(5, 'export', 'done'),
    ];
    backend.emitJob({ type: 'job-updated', job: renderJob(steps), at: Date.now() });

    const failures = await screen.findByTestId('build-failures');
    expect(failures).toHaveTextContent('voice offline');
    expect(screen.getByTestId('build-scene-1')).toHaveAttribute('data-state', 'failed');

    fireEvent.click(screen.getByTestId('build-retry-1'));
    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalled());
    expect(backend.api.render.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'changed', forceScenes: [1] }),
    );

    fireEvent.click(screen.getByTestId('build-placeholder-1'));
    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalledTimes(2));
    expect(backend.api.render.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ placeholders: [1], forceScenes: [1] }),
    );
  });

  it('shows the last build, a player, file size and opens its folder', async () => {
    const last = backend.api.render.last as unknown as { mockImplementation: (fn: unknown) => void };
    last.mockImplementation(async () => ({
      id: 'r1',
      projectId: 'p1',
      mp4Path: 'C:/out/p1/final/video.mp4',
      srtPath: 'C:/out/p1/final/captions.srt',
      durationSec: 42,
      encoder: 'h264_nvenc',
      preview: true,
      createdAt: 1,
      mode: 'preview',
      fileSizeBytes: 12 * 1024 * 1024,
      actualUsd: 0.05,
      estimateLowUsd: 0.02,
      estimateHighUsd: 0.06,
      failedScenes: [],
    }));

    await buildStoryboard();

    expect(await screen.findByTestId('render-last')).toHaveTextContent('Last video: 0:42 · h264_nvenc');
    expect(screen.getByTestId('render-last')).toHaveTextContent('preview');
    expect(screen.getByTestId('build-result')).toHaveTextContent('12.0 MB');
    expect(screen.getByTestId('build-player')).toHaveAttribute(
      'src',
      'lowend-media://media/?path=C%3A%2Fout%2Fp1%2Ffinal%2Fvideo.mp4',
    );

    fireEvent.click(screen.getByTestId('render-open'));
    await waitFor(() => expect(backend.api.render.open).toHaveBeenCalledWith('C:/out/p1/final/video.mp4'));
  });

  it('lists previous builds with actual spend against the estimate', async () => {
    const history = backend.api.render.history as unknown as { mockImplementation: (fn: unknown) => void };
    history.mockImplementation(async () => [
      {
        id: 'h1',
        projectId: 'p1',
        mp4Path: 'C:/out/p1/final/video.mp4',
        srtPath: 'C:/out/p1/final/captions.srt',
        durationSec: 61,
        encoder: 'libx264',
        preview: false,
        createdAt: 1_700_000_000_000,
        mode: 'full',
        fileSizeBytes: 20 * 1024 * 1024,
        actualUsd: 0.11,
        estimateLowUsd: 0.08,
        estimateHighUsd: 0.2,
        failedScenes: [2],
      },
    ]);

    await buildStoryboard();
    expect(await screen.findByTestId('build-history-item')).toHaveTextContent('Full build');
    expect(screen.getByTestId('build-history-item')).toHaveTextContent('1 scene(s) used a placeholder');
  });

  it('explains how to fix a missing FFmpeg and disables starting', async () => {
    backend = installBackend();
    const probe = backend.api.render.probe as unknown as { mockImplementation: (fn: unknown) => void };
    probe.mockImplementation(async () => ({
      available: false,
      ffmpegPath: null,
      version: null,
      encoder: null,
      hardware: false,
      error: 'FFmpeg was not found. Put ffmpeg.exe in resources/ffmpeg or set the path in Settings.',
    }));

    await buildStoryboard();

    expect(await screen.findByTestId('render-ffmpeg-missing')).toHaveTextContent('resources/ffmpeg');
    await waitFor(() => expect(screen.getByTestId('build-start')).toBeDisabled());
  });

  it('lists blocking checks with Fix buttons and keeps Start disabled', async () => {
    backend = installBackend();
    const preflight = backend.api.render.preflight as unknown as { mockImplementation: (fn: unknown) => void };
    preflight.mockImplementation(async () => ({
      checks: [
        { id: 'script', label: 'Script', detail: 'Write a script with at least one scene', status: 'fail', fix: 'script' },
        { id: 'voice', label: 'Voice engine', detail: 'Choose a voice engine', status: 'fail', fix: 'voice' },
        { id: 'pictures', label: 'Pictures', detail: 'Add scenes first', status: 'warn', fix: null },
      ],
      blocking: ['script', 'voice'],
      estimate: { lowUsd: 0, highUsd: 0, lowSec: 10, highSec: 20, currency: 'USD' },
      warnings: [],
      ready: false,
    }));

    await buildStoryboard();

    expect(await screen.findByTestId('build-blocked')).toHaveTextContent('Write a script with at least one scene');
    expect(screen.getByTestId('build-fix-script')).toBeInTheDocument();
    expect(screen.getByTestId('build-fix-voice')).toBeInTheDocument();
    expect(screen.getByTestId('build-start')).toBeDisabled();
  });

  it('shows a toast when the build finishes', async () => {
    await buildStoryboard();
    backend.emitJob({
      type: 'job-updated',
      job: renderJob([step(0, 'export', 'done')], { status: 'done', progress: 100, finishedAt: Date.now() }),
      at: Date.now(),
    });
    expect(await screen.findByTestId('build-toast')).toHaveTextContent('Build finished');
  });
});

describe('render settings', () => {
  async function openSettings(): Promise<void> {
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-settings'));
    await screen.findByTestId('render-aspect-setting');
  }

  it('reports the encoder FFmpeg resolves to', async () => {
    await openSettings();
    const probe = await screen.findByTestId('render-probe');
    expect(probe).toHaveAttribute('data-available', 'yes');
    expect(probe).toHaveTextContent('libx264');
  });

  it('saves shape, frame rate, crossfade, captions and the ffmpeg path', async () => {
    await openSettings();

    fireEvent.change(screen.getByTestId('render-aspect-setting'), { target: { value: '9:16' } });
    fireEvent.change(screen.getByTestId('render-fps-setting'), { target: { value: '60' } });
    fireEvent.change(screen.getByTestId('render-crossfade-setting'), { target: { value: '1.2' } });
    fireEvent.click(screen.getByTestId('render-captions-setting'));
    fireEvent.change(screen.getByTestId('render-ffmpeg-setting'), { target: { value: 'D:/ffmpeg/ffmpeg.exe' } });
    fireEvent.click(screen.getByTestId('settings-save'));

    await waitFor(() => expect(backend.settings.render?.aspect).toBe('9:16'));
    expect(backend.settings.render?.fps).toBe(60);
    expect(backend.settings.render?.crossfadeSec).toBe(1.2);
    expect(backend.settings.render?.burnCaptions).toBe(false);
    expect(backend.settings.render?.ffmpegPath).toBe('D:/ffmpeg/ffmpeg.exe');
  });
});
