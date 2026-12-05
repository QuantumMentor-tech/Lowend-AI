import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import { installBackend } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

async function openNewVideo() {
  const backend = installBackend();
  render(<App />);
  await screen.findByTestId('mode-card-short_film');
  return backend;
}

describe('long-form creation modes', () => {
  it('offers five mode cards and the short-film structure panel', async () => {
    await openNewVideo();
    for (const mode of ['single', 'season', 'rhyme', 'short_film', 'micro_drama']) {
      expect(screen.getByTestId(`mode-card-${mode}`)).toBeTruthy();
    }
    fireEvent.click(screen.getByTestId('mode-card-short_film'));
    expect(await screen.findByTestId('longform-panel')).toBeTruthy();
    expect(screen.getByTestId('screenplay-structure').textContent).toContain('acts');
    expect(screen.getByText('Style bible')).toBeTruthy();
  });

  it('requires a micro-drama hook, cliffhanger, consent and disclosure', async () => {
    await openNewVideo();
    fireEvent.click(screen.getByTestId('mode-card-micro_drama'));
    const exportButton = screen.getByRole('button', { name: 'Export every episode' });
    expect(exportButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('First 3-second hook'), { target: { value: 'She wakes up in his car.' } });
    fireEvent.change(screen.getByLabelText('Episode cliffhanger'), { target: { value: 'The brakes fail.' } });
    fireEvent.change(screen.getByLabelText('Episode title'), { target: { value: 'The Other Wife' } });
    fireEvent.change(screen.getByLabelText('Thumbnail'), { target: { value: 'C:/thumbs/ep1.png' } });
    fireEvent.change(screen.getByLabelText('Season arc'), { target: { value: 'A hidden double life unravels.' } });
    fireEvent.click(screen.getByTestId('voice-consent'));
    fireEvent.click(screen.getByTestId('ai-disclosure'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export every episode' })).not.toBeDisabled());
  });

  it('warns about named copyrighted characters', async () => {
    await openNewVideo();
    fireEvent.click(screen.getByTestId('mode-card-micro_drama'));
    fireEvent.change(screen.getByLabelText('First 3-second hook'), {
      target: { value: 'Batman arrives in a real person documentary.' },
    });
    expect((await screen.findByTestId('content-warnings')).textContent).toMatch(/copyrighted|real person/i);
  });
});
