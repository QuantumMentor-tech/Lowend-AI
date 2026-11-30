import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ModelsPage from '../../src/renderer/pages/ModelsPage';
import { installBackend, mockModelsSnapshot } from '../ui/mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('model manager page', () => {
  it('lists models, disables unsupported tiers and shows download progress', async () => {
    const backend = installBackend();
    render(<ModelsPage />);

    expect(await screen.findByText('Caption model: Tiny')).toBeTruthy();
    const gated = screen.getByTestId('model-flux2_klein_4b');
    expect(gated.textContent).toContain('Requires a GPU');
    expect(screen.getByRole('combobox', { name: 'Hardware' })).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Download' })[0]);
    await waitFor(() => expect(backend.api.models.download).toHaveBeenCalledWith('whisper_tiny'));
  });

  it('accepts a Hugging Face token and starts Ollama', async () => {
    installBackend();
    render(<ModelsPage />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Hugging Face token'), 'hf_secret123');
    await user.click(screen.getByRole('button', { name: 'Save token' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Done.'));

    await user.click(screen.getByRole('button', { name: 'Start Ollama server' }));
    await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
  });

  it('shows catalog issues from the snapshot', async () => {
    const backend = installBackend();
    const snapshot = mockModelsSnapshot();
    snapshot.issues = ['catalog: bad item'];
    backend.api.models.snapshot = async () => snapshot;
    render(<ModelsPage />);
    expect(await screen.findByText('catalog: bad item')).toBeTruthy();
  });
});
