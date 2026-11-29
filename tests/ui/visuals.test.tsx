import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import { installBackend, mockClipboard, type Backend } from './mock-backend';

// Scene 0 has its own [IMG:]; scenes 1-2 share a picture at normal pacing.
const SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = old keeper]',
  '[IMG: a lighthouse in fog]',
  'The lamp went out.',
  '# Chapter 2',
  'Nobody moved.',
  '@Mara: Who is there?',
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
  await screen.findByTestId('visual-fill');
}

describe('visuals panel', () => {
  it('shows the plan, picture count and cost before running', async () => {
    await buildStoryboard();

    // 3 scenes at normal pacing -> 2 pictures; the first has its own [IMG:].
    await waitFor(() => expect(screen.getByTestId('visual-summary')).toHaveTextContent('2 pictures'));
    expect(screen.getByTestId('visual-cost')).toHaveAttribute('data-amount', '0');
    // Scene 0 anchors the first picture (scene 1 is its close-up), scene 2 anchors the second.
    expect(screen.getByTestId('regen-0')).toBeInTheDocument();
    expect(screen.queryByTestId('regen-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('regen-2')).toBeInTheDocument();
  });

  it('updates picture count and cost live when pacing and source change', async () => {
    await buildStoryboard();
    expect(screen.getByTestId('visual-summary')).toHaveTextContent('2 pictures');

    fireEvent.click(screen.getByTestId('pacing-fast'));
    await waitFor(() => expect(screen.getByTestId('visual-summary')).toHaveTextContent('3 pictures'));

    // Calm lets one picture cover all three scenes (the [IMG:] group absorbs the rest).
    fireEvent.click(screen.getByTestId('pacing-calm'));
    await waitFor(() => expect(screen.getByTestId('visual-summary')).toHaveTextContent('1 pictures'));

    fireEvent.click(screen.getByTestId('source-ai'));
    await waitFor(() => expect(screen.getByTestId('visual-cost')).toHaveAttribute('data-amount', '0.003'));
    expect(backend.api.visuals.plan).toHaveBeenCalled();
  });

  it('queues a resumable fill job for the planned pictures', async () => {
    await buildStoryboard();
    fireEvent.click(screen.getByTestId('visual-fill'));

    await waitFor(() => expect(backend.api.visuals.fill).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('visual-message')).toHaveTextContent('Queued 2 picture');
    expect(backend.api.visuals.fill).toHaveBeenCalled();
  });

  it('offers regenerate, swap, upload, import and copy prompt per picture', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    await buildStoryboard();

    fireEvent.click(screen.getByTestId('regen-0'));
    await waitFor(() =>
      expect(backend.api.visuals.regenerate).toHaveBeenCalledWith(expect.objectContaining({ groupIndex: 0 })),
    );

    fireEvent.click(screen.getByTestId('swap-0'));
    await waitFor(() =>
      expect(backend.api.visuals.swap).toHaveBeenCalledWith(expect.objectContaining({ groupIndex: 0, source: 'ai' })),
    );

    fireEvent.click(screen.getByTestId('upload-0'));
    await waitFor(() => expect(backend.api.visuals.upload).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('import-0'));
    await waitFor(() => expect(backend.api.visuals.importClip).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('copy-0'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain('Negative prompt');
  });

  it('forwards the scene auto tags so the job can attach reference sheets', async () => {
    await buildStoryboard();
    await waitFor(() => expect(backend.api.visuals.plan).toHaveBeenCalled());

    const calls = (backend.api.visuals.plan as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    const last = calls.at(-1)?.[0] as { scenes: { characterNames?: string[]; placeName?: string | null }[] };
    expect(last.scenes.some((scene) => scene.characterNames?.includes('Mara'))).toBe(true);
  });

  it('shows the reference warning stored on a picture', async () => {
    backend = installBackend();
    const assets = backend.api.visuals.assets as unknown as { mockImplementation: (fn: unknown) => void };
    assets.mockImplementation(async () => [
      {
        projectId: 'p1',
        groupIndex: 0,
        sceneIdx: 0,
        path: 'C:/out/visuals/p1/x.jpg',
        source: 'ai',
        provider: 'fal',
        model: 'fal-ai/flux/schnell',
        license: 'AI generated',
        sourceUrl: null,
        prompt: 'x',
        promptHash: 'h',
        width: 1024,
        height: 1024,
        camera: 'none',
        variant: 'wide',
        createdAt: 1,
        warnings: ['The chosen image model does not support reference images.'],
      },
    ]);

    await buildStoryboard();
    expect(await screen.findByTestId('visual-warning-0')).toHaveTextContent('does not support reference images');
  });

  it('explains which keys to add when no source is ready', async () => {
    backend = installBackend();
    const plan = backend.api.visuals.plan as unknown as { mockImplementation: (fn: unknown) => void };
    plan.mockImplementation(async (input: { settings: unknown; scenes: { idx: number }[] }) => ({
      settings: input.settings,
      plan: { groups: [], pictureCount: 0, sceneMap: {} },
      assets: [],
      estimate: {
        pictureCount: 0,
        stockPictures: 0,
        aiPictures: 0,
        amount: 0,
        currency: 'USD',
        provider: null,
        model: null,
        note: '',
      },
      stockReady: false,
      aiReady: false,
    }));

    await buildStoryboard();
    const keys = await screen.findByTestId('visual-keys');
    expect(within(keys).getByText('Pixabay')).toBeInTheDocument();
    expect(within(keys).getByText('Pexels')).toBeInTheDocument();
    expect(screen.getByTestId('visual-fill')).toBeDisabled();
  });
});
