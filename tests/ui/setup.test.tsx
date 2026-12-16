import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../src/renderer/App';
import { installBackend, mockSetupState } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('Setup Center', () => {
  it('shows detected hardware, mode cards and re-detects', async () => {
    const backend = installBackend();
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByTestId('nav-setup'));

    expect(await screen.findByText(/NVIDIA RTX 4060 detected/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Detect again' })).toBeTruthy();
    expect(screen.getByText('Local')).toBeTruthy();
    expect(screen.getByText('Cloud')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Detect again' }));
    await waitFor(() => expect(backend.api.setup.detect).toHaveBeenCalled());
  });

  it('paints style previews and filters the style grid', async () => {
    const backend = installBackend();
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByTestId('nav-setup'));
    expect(await screen.findByTestId('style-preview-soft_anime_movie')).toBeTruthy();
    await user.click(screen.getByTestId('style-filter-3D'));
    expect(await screen.findByTestId('style-preview-clay_figures')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Paint' }));
    await waitFor(() => expect(backend.api.look.paintStyle).toHaveBeenCalled(), { timeout: 10_000 });
    expect(await screen.findByText(/Painted \d+\/42 style previews/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Paint again' })).toBeTruthy();
  });

  it('opens the Setup Center from a top-bar status pill', async () => {
    installBackend();
    render(<App />);
    const user = userEvent.setup();
    const pill = await screen.findByTestId('setup-pill-hardware');
    expect(pill).not.toBeVisible();
    const setupStatus = screen.getByText('Setup status', { selector: 'summary' });
    await user.click(setupStatus);
    expect(pill).toBeVisible();
    expect(pill.getAttribute('title')).toContain('NVIDIA RTX 4060');
    await user.keyboard('{Escape}');
    expect(pill).not.toBeVisible();
    await user.click(setupStatus);
    await user.click(pill);
    expect(await screen.findByText('This PC')).toBeTruthy();
  });

  it('explains limited mode and turns on Cloud mode', async () => {
    const backend = installBackend();
    const cloud = mockSetupState('cloud');
    cloud.hardware = {
      ...cloud.hardware,
      class: 'cloud',
      limited: true,
      message: 'No usable GPU detected. With 8 GB RAM this PC is below the CPU-tier minimum.',
      recommendation: 'Use Cloud mode with API keys.',
      limitedWorks: ['Script writing, storyboards and editing', 'Cloud image, video and voice providers with API keys'],
      gpu: { ...cloud.hardware.gpu, vendor: 'none', name: null, usable: false },
      ramGb: 8,
    };
    backend.api.setup.snapshot = vi.fn(async () => cloud);
    backend.api.setup.detect = vi.fn(async () => cloud);
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByTestId('nav-setup'));

    expect(await screen.findByText('Limited mode')).toBeTruthy();
    expect(screen.getByText(/below the CPU-tier minimum/)).toBeTruthy();
    await user.click(screen.getByTestId('setup-mode-cloud'));
    await waitFor(() => expect(backend.api.setup.setMode).toHaveBeenCalledWith('cloud'));
  });
});
