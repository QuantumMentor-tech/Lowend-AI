import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import { DEFAULT_STUDIO_FORMAT } from '../../src/shared/studio';
import { installBackend, type Backend } from './mock-backend';

let backend: Backend;

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

const entry = {
  projectId: 'studio-1',
  title: 'Test title',
  type: 'series' as const,
  progressText: 'S1 E3 of 10',
  completedSeasons: 0,
  completedEpisodes: 2,
  completedParts: 0,
  currentSeason: 1,
  currentEpisode: 3,
  currentPart: 1,
  format: { ...DEFAULT_STUDIO_FORMAT.series, episodesPerSeason: 10 },
  lastStage: 'storyboard' as const,
  updatedAt: 1,
  folderPath: 'C:/data/projects/Test title',
};

describe('Studio title library', () => {
  it('lists titles and resumes one into the workspace', async () => {
    backend = installBackend();
    (backend.api.studio.list as unknown as { mockImplementation(fn: unknown): void }).mockImplementation(async () => [entry]);

    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-projects'));

    const item = await screen.findByTestId('studio-library-item');
    expect(item).toHaveTextContent('Series / Drama · S1 E3 of 10 · Storyboard');

    fireEvent.click(screen.getByTestId('studio-resume-studio-1'));
    expect(await screen.findByTestId('studio-stage-bar')).toHaveTextContent('Test title');
    await waitFor(() => expect(backend.api.studio.state).toHaveBeenCalledWith('studio-1'));
  });

  it('approves a part and saves the story bible', async () => {
    backend = installBackend();
    (backend.api.studio.list as unknown as { mockImplementation(fn: unknown): void }).mockImplementation(async () => [entry]);

    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-projects'));
    await screen.findByTestId('studio-library-item');
    fireEvent.click(screen.getByText('Test title'));
    await screen.findByTestId('studio-detail');

    fireEvent.click(screen.getByTestId('studio-detail-approve-script'));
    await waitFor(() => expect(backend.api.studio.approve).toHaveBeenCalledWith('studio-1', 'script'));

    fireEvent.change(screen.getByTestId('studio-bible'), { target: { value: 'The sea is dangerous.' } });
    fireEvent.click(screen.getByTestId('studio-bible-save'));
    await waitFor(() =>
      expect(backend.api.studio.continuity.saveBible).toHaveBeenCalledWith('studio-1', 'The sea is dangerous.'),
    );
  });

  it('creates a title and opens its workspace', async () => {
    backend = installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-projects'));

    fireEvent.change(screen.getByTestId('studio-new-title'), { target: { value: 'New Film' } });
    fireEvent.change(screen.getByTestId('studio-new-type'), { target: { value: 'film' } });
    fireEvent.click(screen.getByTestId('studio-create'));

    await waitFor(() =>
      expect(backend.api.studio.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'New Film', type: 'film' }),
      ),
    );
    expect(await screen.findByTestId('studio-stage-bar')).toBeInTheDocument();
  });
});
