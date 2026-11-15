import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import { installBackend, type Backend } from './mock-backend';

const SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = an old woman in a yellow raincoat]',
  '[CAST: Finn = a curious nine year old boy]',
  '[IMG: @Mara at the door]',
  'Mara lit the lamp.',
  '@Mara: Who is there?',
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

async function openVoiceStudio(): Promise<void> {
  render(<App />);
  fireEvent.click(await screen.findByTestId('nav-voice'));
  await screen.findByTestId('storyteller-voice');
}

async function withStoryboard(): Promise<void> {
  await openVoiceStudio();
  fireEvent.click(screen.getByTestId('nav-new-video'));
  fireEvent.change(await screen.findByLabelText('Script'), { target: { value: SCRIPT } });
  const build = screen.getByTestId('build-storyboard');
  await waitFor(() => expect(build).not.toBeDisabled());
  fireEvent.click(build);
  await screen.findAllByTestId('scene-card');
  fireEvent.click(screen.getByTestId('nav-voice'));
  await screen.findByTestId('storyteller-voice');
}

describe('Voice Studio', () => {
  it('applies a template and autosaves voice + speed without a Save button', async () => {
    await openVoiceStudio();
    expect(backend.settings.narration.storyteller.speed).toBe(1);

    fireEvent.click(screen.getByTestId('template-bedtime'));

    await waitFor(() => expect(backend.settings.narration.storyteller.speed).toBeCloseTo(0.85, 2));
    expect(backend.settings.narration.templateId).toBe('bedtime');
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
  });

  it('switches narration mode and autosaves it', async () => {
    await openVoiceStudio();
    fireEvent.click(screen.getByTestId('mode-per-character'));
    await waitFor(() => expect(backend.settings.narration.mode).toBe('per-character'));
  });

  it('changes speed from the slider and saves immediately', async () => {
    await openVoiceStudio();
    const slider = screen.getByTestId('storyteller-speed');
    fireEvent.change(slider, { target: { value: '1.3' } });
    await waitFor(() => expect(backend.settings.narration.storyteller.speed).toBeCloseTo(1.3, 5));
  });

  it('suggests three voices per character, best first, and saves the pick', async () => {
    await withStoryboard();
    fireEvent.click(screen.getByTestId('mode-per-character'));

    const mara = await screen.findByTestId('character-Mara');
    const suggestions = within(mara).getAllByTestId(/^suggest-Mara-/);
    expect(suggestions).toHaveLength(3);
    // The old woman gets the warm female voice first.
    expect(suggestions[0]).toHaveTextContent('Aria');

    fireEvent.click(suggestions[0]);
    await waitFor(() => expect(backend.settings.narration.characters.Mara?.voice).toBe('en-US-AriaNeural'));
  });

  it('auditions a voice through the provider bridge', async () => {
    await openVoiceStudio();
    fireEvent.click(screen.getByTestId('audition-storyteller'));

    await waitFor(() =>
      expect(backend.api.narration.audition).toHaveBeenCalledWith({
        provider: 'edge',
        voice: 'en-US-AriaNeural',
        speed: 1,
      }),
    );
    expect(await screen.findByTestId('voice-message')).toHaveTextContent('Played a sample');
  });

  it('queues a resumable narration job for the built storyboard', async () => {
    await withStoryboard();
    fireEvent.click(screen.getByTestId('render-narration'));

    await waitFor(() => expect(backend.api.narration.render).toHaveBeenCalledTimes(1));
    const payload = (backend.api.narration.render as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][0] as {
      projectId: string;
      scenes: { idx: number }[];
      settings: { mode: string };
    };
    expect(payload.scenes).toHaveLength(1);
    expect(payload.settings.mode).toBe('one');
    expect(await screen.findByTestId('voice-message')).toHaveTextContent('Queued 1 scene');
  });

  it('saves whisper paths immediately and blocks caption export until audio exists', async () => {
    await openVoiceStudio();
    fireEvent.change(screen.getByTestId('whisper-bin'), { target: { value: 'C:/tools/whisper-cli.exe' } });
    await waitFor(() => expect(backend.settings.whisper.binPath).toBe('C:/tools/whisper-cli.exe'));
    expect(screen.getByTestId('export-captions')).toBeDisabled();
  });
});
