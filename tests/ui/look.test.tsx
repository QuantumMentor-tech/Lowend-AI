import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import { installBackend, type Backend } from './mock-backend';

let backend: Backend;

beforeEach(() => {
  backend = installBackend();
  document.documentElement.classList.add('dark');
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

async function openLookTab(): Promise<void> {
  render(<App />);
  await screen.findByTestId('stage-look');
  fireEvent.click(screen.getByTestId('stage-look'));
  await screen.findByTestId('look-preview');
}

describe('look tab', () => {
  it('lists only the presets that passed the gate', async () => {
    await openLookTab();

    for (const id of ['cinematic', 'storybook', 'noir', 'pastel', 'documentary', 'retro']) {
      expect(screen.getByTestId('look-preset-' + id)).toBeInTheDocument();
    }
    expect(screen.getByTestId('look-preset-noir')).toHaveTextContent('10 test prompts passed');
  });

  it('applies a preset to the grade, effects and captions', async () => {
    await openLookTab();

    fireEvent.click(screen.getByTestId('look-preset-retro'));

    await waitFor(() => expect(screen.getByTestId('look-preset-retro')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByTestId('look-grain')).not.toBeVisible();
    fireEvent.click(screen.getByText('Fine-tune colors and effects'));
    expect(screen.getByTestId('look-grain')).toBeVisible();
    expect(screen.getByTestId('look-grain')).toHaveValue('24');
    expect(screen.getByTestId('look-caption-style')).toHaveValue('bold-pop');
  });

  it('switches the grade mode and video type', async () => {
    await openLookTab();

    fireEvent.click(screen.getByText('Fine-tune colors and effects'));
    fireEvent.change(screen.getByTestId('look-grade-mode'), { target: { value: 'custom' } });
    fireEvent.change(screen.getByTestId('look-video-type'), { target: { value: 'horror' } });

    await waitFor(() => expect(screen.getByTestId('look-grade-mode')).toHaveValue('custom'));
    expect(screen.getByTestId('look-video-type')).toHaveValue('horror');
    await waitFor(() => expect(backend.api.look.preview).toHaveBeenCalled());
  });

  it('turns a manual slider change into a custom grade', async () => {
    await openLookTab();

    fireEvent.click(screen.getByText('Fine-tune colors and effects'));
    fireEvent.change(screen.getByTestId('look-grade-mode'), { target: { value: 'off' } });
    await waitFor(() => expect(screen.getByTestId('look-grade-mode')).toHaveValue('off'));

    fireEvent.change(screen.getByTestId('look-grade-brightness'), { target: { value: '0.1' } });
    await waitFor(() => expect(screen.getByTestId('look-grade-mode')).toHaveValue('custom'));
  });

  it('matches the colour of a chosen frame', async () => {
    await openLookTab();

    fireEvent.click(screen.getByText('Fine-tune colors and effects'));
    fireEvent.click(screen.getByTestId('look-match-frame'));

    await waitFor(() => expect(backend.api.look.matchFrame).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('look-grade-mode')).toHaveValue('reference'));
    expect(await screen.findByTestId('look-message')).toHaveTextContent('Matched 128, 96, 80');
  });

  it('offers every caption style', async () => {
    await openLookTab();

    const select = screen.getByTestId('look-caption-style');
    const values = within(select)
      .getAllByRole('option')
      .map((option) => (option as HTMLOptionElement).value);
    expect(values).toEqual(['karaoke', 'pill', 'boxed', 'bold-pop', 'cinematic', 'minimal', 'neon', 'outline']);
  });

  it('toggles captions off', async () => {
    await openLookTab();

    fireEvent.click(screen.getByTestId('look-captions-enabled'));
    await waitFor(() => expect(screen.getByTestId('look-captions-enabled')).not.toBeChecked());
  });

  it('chooses a logo for the watermark', async () => {
    await openLookTab();

    fireEvent.click(screen.getByTestId('look-watermark-enabled'));
    fireEvent.click(screen.getByText('Watermark settings', { selector: 'summary' }));
    fireEvent.change(screen.getByTestId('look-watermark-kind'), { target: { value: 'logo' } });
    fireEvent.click(screen.getByTestId('look-choose-logo'));

    await waitFor(() => expect(backend.api.look.chooseLogo).toHaveBeenCalled());
    expect(await screen.findByTestId('look-logo')).toHaveTextContent('logo.png');
  });

  it('saves a named style with reference images', async () => {
    await openLookTab();

    fireEvent.change(screen.getByTestId('look-style-name'), { target: { value: 'Warm film' } });
    fireEvent.change(screen.getByTestId('look-style-description'), {
      target: { value: 'Soft warm light' },
    });
    fireEvent.click(screen.getByTestId('look-add-references'));
    await waitFor(() => expect(screen.getByTestId('look-references')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('look-save-style'));

    await waitFor(() => expect(backend.api.look.saveStyle).toHaveBeenCalledTimes(1));
    const input = vi.mocked(backend.api.look.saveStyle).mock.calls[0][0];
    expect(input.name).toBe('Warm film');
    expect(input.description).toBe('Soft warm light');
    expect(input.referenceImages).toEqual(['C:/out/look/ref-1.png']);
    expect(input.grade).toBeTruthy();
    expect(await screen.findByTestId('look-message')).toHaveTextContent('Saved.');
  });

  it('applies a saved style from the list', async () => {
    const style = {
      id: 'style-9',
      name: 'Night shoot',
      description: 'Cold and dark',
      promptSuffix: 'cold night photography',
      referenceImages: [],
      grade: { ...backend.settings.look.grade, mode: 'custom' as const, brightness: -0.15 },
      effects: { grain: 20, vignette: 0.5, letterbox: 0.05 },
      captions: { ...backend.settings.look.captions, style: 'outline' as const },
      watermark: backend.settings.look.watermark,
      createdAt: 1,
    };
    backend.api.look.snapshot = vi.fn(async () => ({
      presets: [],
      styles: [style],
      current: backend.settings.look,
      frame: null,
      gradeReason: 'Custom grade.',
      warnings: [],
    }));

    await openLookTab();
    fireEvent.click(await screen.findByTestId('look-style-style-9'));

    await waitFor(() => expect(screen.getByTestId('look-grade-brightness')).toHaveValue('-0.15'));
    expect(screen.getByTestId('look-caption-style')).toHaveValue('outline');
    expect(screen.getByTestId('look-grain')).toHaveValue('20');
  });

  it('deletes a saved style', async () => {
    const style = {
      id: 'style-9',
      name: 'Night shoot',
      description: '',
      promptSuffix: '',
      referenceImages: [],
      grade: backend.settings.look.grade,
      effects: backend.settings.look.effects,
      captions: backend.settings.look.captions,
      watermark: backend.settings.look.watermark,
      createdAt: 1,
    };
    backend.api.look.snapshot = vi.fn(async () => ({
      presets: [],
      styles: [style],
      current: backend.settings.look,
      frame: null,
      gradeReason: 'Custom grade.',
      warnings: [],
    }));

    await openLookTab();
    fireEvent.click(await screen.findByTestId('look-delete-style-9'));

    await waitFor(() => expect(backend.api.look.removeStyle).toHaveBeenCalledWith('style-9'));
  });

  it('shows the preview frame and the grade reason', async () => {
    await openLookTab();

    await waitFor(() => expect(screen.getByTestId('look-preview').querySelector('img')).not.toBeNull());
    expect(screen.getByTestId('look-grade-reason')).toHaveTextContent('Automatic grade for "story" videos.');
  });

  it('shows warnings returned by main', async () => {
    backend.api.look.snapshot = vi.fn(async () => ({
      presets: [],
      styles: [],
      current: backend.settings.look,
      frame: null,
      gradeReason: 'Custom grade.',
      warnings: ['The watermark logo is missing on disk: C:/logo.png'],
    }));

    await openLookTab();
    expect(await screen.findByTestId('look-warnings')).toHaveTextContent('missing on disk');
  });

  it('resets the look to the defaults', async () => {
    await openLookTab();

    fireEvent.click(screen.getByTestId('look-preset-noir'));
    await waitFor(() => expect(screen.getByTestId('look-grain')).toHaveValue('18'));

    fireEvent.click(screen.getByTestId('look-reset'));
    await waitFor(() => expect(screen.getByTestId('look-grain')).toHaveValue('0'));
    expect(screen.getByTestId('look-caption-style')).toHaveValue('pill');
  });

  it('sends the look with the build', async () => {
    render(<App />);
    await screen.findByLabelText('Script');
    fireEvent.change(screen.getByLabelText('Script'), {
      target: { value: '[TITLE: T]\nA line.\n' },
    });
    const buildStoryboard = screen.getByTestId('build-storyboard');
    await waitFor(() => expect(buildStoryboard).not.toBeDisabled());
    fireEvent.click(buildStoryboard);
    await screen.findAllByTestId('scene-card');

    fireEvent.click(screen.getByTestId('stage-look'));
    await screen.findByTestId('look-preview');
    fireEvent.click(screen.getByTestId('look-preset-cinematic'));
    fireEvent.click(screen.getByTestId('stage-storyboard'));

    await waitFor(() => expect(screen.getByTestId('build-start')).toBeEnabled());
    fireEvent.click(screen.getByTestId('build-start'));

    await waitFor(() => expect(backend.api.render.start).toHaveBeenCalled());
    const input = vi.mocked(backend.api.render.start).mock.calls[0][0];
    expect(input.look).toBeTruthy();
    expect(input.look?.preset).toBe('cinematic');
  });
});
