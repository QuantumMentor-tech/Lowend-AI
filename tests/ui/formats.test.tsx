import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import { installBackend } from './mock-backend';

const RHYME_PLAN = {
  lines: [{ index: 1, text: 'Twinkle little star', stanza: 0 }],
  beats: [
    {
      index: 0,
      stanza: 0,
      lines: [{ index: 1, text: 'Twinkle little star', stanza: 0 }],
      picturePrompt: 'a star',
      durationSec: 1.6,
    },
  ],
  pictureCount: 1,
  estimatedSec: 1.6,
  settings: {
    musicStyle: 'kids' as const,
    customStyle: '',
    singer: null,
    karaoke: true,
    lyricsSource: 'ai' as const,
  },
  warnings: [],
};

const CALL = {
  offeringId: 'o1',
  provider: 'openrouter',
  model: 'm1',
  attempts: 1,
  durationMs: 5,
  cost: { estimated: 0.01, actual: 0.01, currency: 'USD' },
};

beforeEach(() => {
  installBackend();
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

describe('format AI writers', () => {
  it('writes rhyme lyrics through the bridge and marks the source as AI', async () => {
    const backend = installBackend();
    vi.mocked(backend.api.formats.writeRhyme).mockResolvedValue({
      ok: true,
      value: { lyrics: 'Twinkle little star', plan: RHYME_PLAN, call: CALL },
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Mode'), { target: { value: 'rhyme' } });

    fireEvent.change(screen.getByTestId('rhyme-topic'), { target: { value: 'a star' } });
    fireEvent.click(screen.getByTestId('rhyme-write'));

    await waitFor(() =>
      expect((screen.getByTestId('rhyme-lyrics') as HTMLTextAreaElement).value).toBe('Twinkle little star'),
    );
    expect(backend.api.formats.writeRhyme).toHaveBeenCalledWith(
      expect.objectContaining({ topic: 'a star', settings: expect.objectContaining({ lyricsSource: 'paste' }) }),
    );
    expect(screen.getByTestId('rhyme-build')).toBeEnabled();
  });

  it('writes an explainer and plans the doodle from the generated script', async () => {
    const backend = installBackend();
    vi.mocked(backend.api.formats.planDoodle).mockResolvedValue({
      beats: [
        {
          index: 0,
          sceneIdx: 0,
          text: 'A gear turns slowly.',
          picturePrompt: 'a gear',
          durationSec: 2,
          card: null,
        },
      ],
      pictureCount: 1,
      durationSec: 2,
      transitionSec: 0,
      warnings: [],
    });
    vi.mocked(backend.api.formats.writeExplainer).mockResolvedValue({
      ok: true,
      value: {
        script: '[IMG: a gear]\nA gear turns slowly.',
        plan: {
          beats: [],
          pictureCount: 0,
          durationSec: 0,
          transitionSec: 0,
          warnings: [],
        },
        call: CALL,
      },
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Script'), {
      target: { value: '[IMG: a lighthouse]\nA lamp turns.' },
    });
    fireEvent.click(screen.getByTestId('build-storyboard'));
    fireEvent.click(await screen.findByTestId('stage-build'));

    fireEvent.change(screen.getByTestId('doodle-topic'), { target: { value: 'gears' } });
    fireEvent.click(screen.getByTestId('doodle-write'));

    await waitFor(() =>
      expect(backend.api.formats.planDoodle).toHaveBeenCalledWith(
        expect.objectContaining({
          scenes: expect.arrayContaining([expect.objectContaining({ narration: 'A gear turns slowly.' })]),
        }),
      ),
    );
    await waitFor(() => expect(screen.getByTestId('doodle-build')).toBeEnabled());
  });
});
