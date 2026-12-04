import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import { installBackend } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

async function openSeasons() {
  const backend = installBackend();
  render(<App />);
  fireEvent.click(await screen.findByTestId('nav-seasons'));
  await screen.findByRole('heading', { name: 'Seasons', level: 1 });
  return backend;
}

describe('Seasons page', () => {
  it('shows the New season button and the exact empty state', async () => {
    await openSeasons();
    expect(screen.getByTestId('season-new-button')).toHaveTextContent('New season');
    expect(screen.getByTestId('season-empty')).toHaveTextContent(
      'No seasons yet. Click New season, write the characters once and the first episode.',
    );
  });

  it('creates a season and its first episode with detected characters', async () => {
    const backend = await openSeasons();
    backend.api.seasons.detect = vi.fn(async () => [
      {
        name: 'Mia',
        description: 'A curious girl',
        source: 'dialogue' as const,
        mentions: 4,
        firstLine: 1,
        known: false,
      },
    ]);
    backend.api.seasons.nextEpisode = vi.fn(async (input) => ({
      episode: {
        id: 'ep-1',
        seasonId: input.seasonId,
        number: 1,
        title: input.title,
        script: input.script,
        createdAt: 1,
        updatedAt: 1,
      },
      cast: [],
      added: [],
      suggestions: [],
    }));

    fireEvent.change(screen.getByTestId('season-new-title'), { target: { value: 'Mia and the Moon' } });
    fireEvent.change(screen.getByTestId('season-first-title'), { target: { value: 'The first night' } });
    fireEvent.change(screen.getByTestId('season-first-script'), {
      target: { value: 'MIA: Look at the moon!\nNARRATOR: Mia waves.' },
    });
    fireEvent.click(screen.getByTestId('season-first-detect'));
    await waitFor(() => expect(backend.api.seasons.detect).toHaveBeenCalled());
    expect(await screen.findByTestId('season-first-character-Mia')).toBeTruthy();
    fireEvent.click(screen.getByTestId('season-create'));
    await waitFor(() =>
      expect(backend.api.seasons.nextEpisode).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'The first night',
          newCharacters: [expect.objectContaining({ name: 'Mia' })],
        }),
      ),
    );
  });
});
