import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import { installBackend } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

async function openAccounts() {
  const backend = installBackend();
  render(<App />);
  fireEvent.click(await screen.findByTestId('nav-accounts'));
  await screen.findByRole('heading', { name: 'Cloud accounts' });
  return backend;
}

describe('Cloud accounts', () => {
  it('shows provider cards with formats, help links and status', async () => {
    await openAccounts();
    for (const id of ['openrouter', 'gemini', 'huggingface', 'higgsfield', 'fal', 'elevenlabs']) {
      expect(screen.getByTestId(`account-status-${id}`)).toHaveTextContent('Not connected');
      expect(screen.getByTestId(`account-key-${id}`)).toBeTruthy();
    }
    expect(screen.getByText(/Format: sk-or-v1-/)).toBeTruthy();
    expect(screen.getByText(/Format: key_id:key_secret/)).toBeTruthy();
    expect(screen.getByText(/Get the key at openrouter.ai/)).toBeTruthy();
  });

  it('validates a pasted key through the key test and marks the card connected', async () => {
    const backend = await openAccounts();
    fireEvent.change(screen.getByTestId('account-key-openrouter'), {
      target: { value: `sk-or-v1-${'a'.repeat(48)}` },
    });
    fireEvent.click(screen.getByTestId('account-connect-openrouter'));
    await waitFor(() => expect(backend.api.keys.connect).toHaveBeenCalledWith('openrouter', `sk-or-v1-${'a'.repeat(48)}`));
    await waitFor(() => expect(screen.getByTestId('account-status-openrouter')).toHaveTextContent('Connected'));
  });

  it.each(['openrouter', 'gemini', 'higgsfield', 'fal', 'elevenlabs'])('reports a failed %s request beside its Connect button', async (id) => {
    const backend = await openAccounts();
    vi.mocked(backend.api.keys.connect).mockRejectedValueOnce(new Error('credential must never be shown'));
    fireEvent.change(screen.getByTestId(`account-key-${id}`), { target: { value: 'synthetic-key' } });
    fireEvent.click(screen.getByTestId(`account-connect-${id}`));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not complete the connection check');
    expect(screen.getByTestId(`account-message-${id}`)).not.toHaveTextContent('credential must never be shown');
    expect(screen.getByTestId(`account-connect-${id}`)).toBeEnabled();
  });

  it('opens the ledger page with actual spend and the auto-pause option', async () => {
    installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-ledger'));
    expect(await screen.findByRole('heading', { name: 'Cost ledger', level: 1 })).toBeTruthy();
    expect(screen.getByTestId('auto-pause-over-estimate')).toBeTruthy();
    expect(await screen.findByTestId('ledger-actual')).toHaveTextContent('$0.0019');
  });

  it('refreshes a saved Google key and shows the discovered automatic video route', async () => {
    const backend = await openAccounts();
    fireEvent.change(screen.getByTestId('account-key-gemini'), { target: { value: 'synthetic-google-key' } });
    fireEvent.click(screen.getByTestId('account-connect-gemini'));
    const refresh = await screen.findByRole('button', { name: 'Refresh Google models' });
    const picker = screen.getByRole('combobox', { name: 'Video scenes model' });
    expect(picker).toBeDisabled();
    const catalog = await backend.api.ai.catalog();
    const video = {
      id: 'gemini/omni-1.2-flash', kind: 'video', provider: 'gemini', model: 'gemini-omni-1.2-flash',
      label: 'Gemini Omni 1.2 Flash', enabled: true, pricing: { unit: 'video_second', perUnit: 0.07 },
      capabilities: { kind: 'video' },
    } as const;
    vi.spyOn(backend.api.ai, 'catalog').mockResolvedValue({
      ...catalog,
      modelRouting: { video: { options: [video], selected: video.id, automatic: video.id } },
    });

    fireEvent.click(refresh);

    await waitFor(() => expect(picker).toBeEnabled());
    expect(backend.api.keys.detect).toHaveBeenCalledWith('gemini');
    expect(screen.getByTestId('model-picker-video')).toHaveTextContent('Gemini Omni 1.2 Flash');
  });

  it('keeps model routing empty when there are no connected providers', async () => {
    await openAccounts();
    expect(screen.getByTestId('model-picker-llm')).toBeTruthy();
    expect(screen.getByTestId('model-picker-image')).toBeTruthy();
    expect(screen.getByTestId('model-picker-video')).toBeTruthy();
    expect(screen.getByTestId('model-picker-tts')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Script / AI text model' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'SFX model' })).toBeDisabled();
  });
});

