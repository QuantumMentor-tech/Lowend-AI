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
  it('shows the five provider cards with formats, help links and status', async () => {
    await openAccounts();
    for (const id of ['openrouter', 'gemini', 'higgsfield', 'fal', 'elevenlabs']) {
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
    await waitFor(() => expect(backend.api.keys.test).toHaveBeenCalledWith('openrouter'));
    await waitFor(() => expect(screen.getByTestId('account-status-openrouter')).toHaveTextContent('Connected'));
  });

  it('opens the ledger page with actual spend and the auto-pause option', async () => {
    installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-ledger'));
    expect(await screen.findByRole('heading', { name: 'Cost ledger', level: 1 })).toBeTruthy();
    expect(screen.getByTestId('auto-pause-over-estimate')).toBeTruthy();
    expect(await screen.findByTestId('ledger-actual')).toHaveTextContent('$0.0019');
  });

  it('shows automatic model picks with live prices and failover', async () => {
    await openAccounts();
    expect(screen.getByTestId('model-picker-llm')).toBeTruthy();
    expect(screen.getByTestId('model-picker-image')).toBeTruthy();
    expect(screen.getByTestId('model-picker-video')).toBeTruthy();
    expect(screen.getByTestId('model-picker-tts')).toBeTruthy();
    expect(screen.getAllByText(/Failover:/).length).toBeGreaterThan(0);
  });
});

