import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import { installBackend } from './mock-backend';

const memory = new Map<string, string>();

beforeEach(() => {
  memory.clear();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

async function openSettings() {
  const backend = installBackend();
  render(<App />);
  fireEvent.click(await screen.findByTestId('nav-settings'));
  await screen.findByTestId('settings-save');
  return backend;
}

describe('Settings D', () => {
  it('autosaves a draft but only applies it on Save', async () => {
    const backend = await openSettings();
    expect(screen.getByTestId('settings-apply-notice').textContent).toContain('Changes apply to new jobs only');
    expect(backend.settings.render?.resolution).toBe('1080p');

    fireEvent.change(screen.getByTestId('render-resolution-setting'), { target: { value: '720p' } });
    expect(backend.settings.render?.resolution).toBe('1080p');
    expect(memory.get('lowend.settings.draft.v1')).toContain('720p');

    fireEvent.click(screen.getByTestId('settings-save'));
    await waitFor(() => expect(backend.settings.render?.resolution).toBe('720p'));
  });

  it('validates URLs and paths before saving', async () => {
    await openSettings();
    fireEvent.change(screen.getByTestId('settings-images-engine'), { target: { value: 'javascript:alert(1)' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Image engine URL');
    expect(screen.getByTestId('settings-save')).toBeDisabled();
  });

  it('lists third-party libraries and catalog models with licences', async () => {
    await openSettings();
    expect(await screen.findByText('Third-party licences')).toBeTruthy();
    expect(screen.getByTestId('licenses-table').textContent).toContain('Electron');
    expect(screen.getByTestId('licenses-table').textContent).toContain('Caption model');
  });

  it('auto-tunes for the detected GPU and exposes stock/backup controls', async () => {
    await openSettings();
    fireEvent.change(screen.getByTestId('render-resolution-setting'), { target: { value: '2160p' } });
    fireEvent.click(screen.getByText('Auto-tune for this PC'));
    await waitFor(() => expect((screen.getByTestId('render-resolution-setting') as HTMLSelectElement).value).toBe('1080p'));
    expect(screen.getByTestId('stock-key-pexels')).toBeTruthy();
    expect(screen.getByTestId('stock-key-pixabay')).toBeTruthy();
    expect(screen.getAllByText('Export settings').length).toBeGreaterThan(0);
    expect(screen.getByText(/Exports never include API keys/)).toBeTruthy();
  });
});
