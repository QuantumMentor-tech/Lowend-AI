import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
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
  await screen.findByTestId('render-preview');
}

describe('render panel', () => {
  it('shows the encoder and offers a preview and a full build', async () => {
    await buildStoryboard();

    expect(await screen.findByTestId('render-encoder')).toHaveTextContent('libx264');
    expect(screen.getByTestId('render-preview')).toHaveTextContent('Preview first 3 scenes');
    await waitFor(() => expect(screen.getByTestId('render-build')).toBeEnabled());
    expect(backend.api.render.probe).toHaveBeenCalled();
  });

  it('queues a preview with the chosen shape, crossfade and captions', async () => {
    await buildStoryboard();
    await waitFor(() => expect(screen.getByTestId('render-preview')).toBeEnabled());

    fireEvent.click(screen.getByTestId('aspect-9:16'));
    fireEvent.change(screen.getByTestId('render-crossfade'), { target: { value: '1.2' } });
    fireEvent.click(screen.getByTestId('render-burn-captions'));
    fireEvent.click(screen.getByTestId('render-preview'));

    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalledTimes(1));
    expect(backend.api.render.start).toHaveBeenCalledWith(
      expect.objectContaining({
        preview: true,
        crossfadeSec: 1.2,
        burnCaptions: false,
        visual: expect.objectContaining({ aspect: '9:16' }),
        scenes: expect.arrayContaining([expect.objectContaining({ idx: 0 })]),
      }),
    );
    expect(await screen.findByTestId('render-message')).toHaveTextContent('Queued the preview build');
  });

  it('queues the full build when the primary button is used', async () => {
    await buildStoryboard();
    await waitFor(() => expect(screen.getByTestId('render-build')).toBeEnabled());

    fireEvent.click(screen.getByTestId('render-build'));

    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalledTimes(1));
    expect(backend.api.render.start).toHaveBeenCalledWith(expect.objectContaining({ preview: false }));
    expect(await screen.findByTestId('render-message')).toHaveTextContent('Queued the full build');
  });

  it('follows the job with steps and pause controls', async () => {
    await buildStoryboard();
    const job = makeJob({ id: 'job-render-1', kind: 'render.build', title: 'Build everything', progress: 55 });

    backend.emitJob({ type: 'job-created', job, at: Date.now() });

    const bar = await screen.findByTestId('render-progress');
    expect(bar).toHaveAttribute('data-progress', '55');
    expect(screen.getByTestId('render-step-0')).toHaveTextContent('Demo step 1 of 10');

    fireEvent.click(screen.getByTestId('render-pause'));
    await waitFor(() => expect(backend.api.jobs.pause).toHaveBeenCalledWith('job-render-1'));
  });

  it('shows the last render and opens its folder', async () => {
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
    }));

    await buildStoryboard();

    expect(await screen.findByTestId('render-last')).toHaveTextContent('Last video: 0:42 · h264_nvenc');
    expect(screen.getByTestId('render-last')).toHaveTextContent('preview');

    fireEvent.click(screen.getByTestId('render-open'));
    await waitFor(() => expect(backend.api.render.open).toHaveBeenCalledWith('C:/out/p1/final/video.mp4'));
  });

  it('explains how to fix a missing FFmpeg and disables building', async () => {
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
    expect(screen.getByTestId('render-preview')).toBeDisabled();
    expect(screen.getByTestId('render-build')).toBeDisabled();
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
    await waitFor(() => expect(backend.settings.render?.aspect).toBe('9:16'));

    fireEvent.change(screen.getByTestId('render-fps-setting'), { target: { value: '60' } });
    await waitFor(() => expect(backend.settings.render?.fps).toBe(60));

    fireEvent.change(screen.getByTestId('render-crossfade-setting'), { target: { value: '1.2' } });
    await waitFor(() => expect(backend.settings.render?.crossfadeSec).toBe(1.2));

    fireEvent.click(screen.getByTestId('render-captions-setting'));
    await waitFor(() => expect(backend.settings.render?.burnCaptions).toBe(false));

    fireEvent.change(screen.getByTestId('render-ffmpeg-setting'), { target: { value: 'D:/ffmpeg/ffmpeg.exe' } });
    await waitFor(() => expect(backend.settings.render?.ffmpegPath).toBe('D:/ffmpeg/ffmpeg.exe'));
  });
});
