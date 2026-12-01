import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import StoragePanel from '../../src/renderer/features/storage/StoragePanel';
import FirstRunDialog from '../../src/renderer/features/storage/FirstRunDialog';
import { installBackend, mockStorageSnapshot } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('storage panel', () => {
  it('shows the data root, folder sizes and local counters', async () => {
    installBackend();
    render(<StoragePanel />);
    expect(await screen.findByTestId('data-root')).toBeTruthy();
    expect(screen.getByTestId('data-root').textContent).toBe('C:/data');
    expect(screen.getByTestId('storage-size-cache').textContent).toContain('1 KB');
    expect(screen.getByTestId('usage-builds').textContent).toBe('4');
    expect(screen.getByTestId('usage-cost').textContent).toBe('$1.23');
    expect(screen.getByTestId('usage-downloads').textContent).toBe('2');
  });

  it('chooses and moves the root, then cleans the cache', async () => {
    const backend = installBackend();
    const user = userEvent.setup();
    render(<StoragePanel />);
    await screen.findByTestId('storage-choose-root');

    await user.click(screen.getByTestId('storage-choose-root'));
    await waitFor(() => expect(backend.api.storage.chooseRoot).toHaveBeenCalled());
    await user.click(await screen.findByTestId('storage-move-root'));
    await waitFor(() => expect(backend.api.storage.moveRoot).toHaveBeenCalledWith('D:/Lowend data'));
    expect(await screen.findByText(/2 KB/)).toBeTruthy();

    await user.click(screen.getByTestId('storage-clean-cache'));
    await waitFor(() => expect(backend.api.storage.cleanCache).toHaveBeenCalled());
    expect(screen.getByTestId('storage-size-cache').textContent).toContain('1 KB');
  });
});

describe('first run dialog', () => {
  it('offers the default root or a chosen folder and then closes', async () => {
    const backend = installBackend();
    const snapshot = mockStorageSnapshot();
    snapshot.firstRun = true;
    backend.api.storage.snapshot = vi.fn(async () => snapshot);
    const user = userEvent.setup();
    render(<FirstRunDialog />);

    expect(await screen.findByTestId('first-run')).toBeTruthy();
    await user.click(screen.getByTestId('first-run-choose'));
    await waitFor(() => expect(backend.api.storage.chooseRoot).toHaveBeenCalled());
    expect(screen.getByTestId('first-run-chosen').textContent).toContain('D:/Lowend data');

    await user.click(screen.getByTestId('first-run-continue'));
    await waitFor(() => expect(backend.api.storage.completeFirstRun).toHaveBeenCalledWith('D:/Lowend data'));
    await waitFor(() => expect(screen.queryByTestId('first-run')).toBeNull());
  });
});
