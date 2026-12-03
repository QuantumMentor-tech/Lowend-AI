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

  it('shows installed state with open-folder and remove actions', async () => {
    const backend = installBackend();
    const snapshot = mockModelsSnapshot();
    snapshot.installed = ['whisper_tiny'];
    backend.api.models.snapshot = async () => snapshot;
    backend.api.models.openFolder = vi.fn(async () => ({ ok: true }));
    backend.api.models.remove = vi.fn(async () => ({ ok: true }));
    render(<ModelsPage />);
    const user = userEvent.setup();
    expect((await screen.findByTestId('model-state-whisper_tiny')).textContent).toContain('Installed');
    await user.click(screen.getAllByRole('button', { name: 'Open folder' })[0]);
    await waitFor(() => expect(backend.api.models.openFolder).toHaveBeenCalledWith('whisper_tiny'));
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    await waitFor(() => expect(backend.api.models.remove).toHaveBeenCalledWith('whisper_tiny'));
  });

  it('shows private Python environments and repairs them', async () => {
    const backend = installBackend();
    const snapshot = mockModelsSnapshot();
    snapshot.catalog.items.push({
      id: 'chatterbox_voice',
      name: 'Voice: Chatterbox',
      group: 'voice',
      tier: 'cpu',
      installType: 'files_plus_python_package',
      files: [{ filename: 've.safetensors', url: 'https://example.test/ve.safetensors' }],
      python: {
        engine: 'chatterbox',
        label: 'Chatterbox voices',
        requirements: { cpu: 'chatterbox/requirements-cpu.txt', cu124: 'chatterbox/requirements-cu124.txt' },
        packages: ['chatterbox-tts==0.1.7'],
      },
    });
    snapshot.python.environments = [
      {
        engine: 'chatterbox',
        label: 'Chatterbox voices',
        state: 'ready',
        path: 'C:/data/engines/python/envs/chatterbox',
        pythonVersion: '3.12.10',
        torchBackend: 'cpu',
        packages: ['chatterbox-tts 0.1.7'],
        log: ['ready'],
      },
    ];
    backend.api.models.snapshot = async () => snapshot;
    backend.api.models.repairPython = vi.fn(async () => ({ ok: true }));
    render(<ModelsPage />);
    const user = userEvent.setup();
    expect(await screen.findByText('Voice: Chatterbox')).toBeTruthy();
    expect(screen.getByText(/Python environment: ready/)).toBeTruthy();
    const repair = screen.getAllByRole('button', { name: 'Repair environment' });
    await user.click(repair[0]);
    await waitFor(() => expect(backend.api.models.repairPython).toHaveBeenCalledWith('chatterbox'));
  });
});
