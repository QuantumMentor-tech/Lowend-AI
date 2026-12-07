import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ModelsPage from '../../src/renderer/pages/ModelsPage';
import { installBackend, mockModelsSnapshot } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

function setup() {
  const backend = installBackend();
  const snapshot = mockModelsSnapshot();
  snapshot.catalog.items = [
    {
      id: 'whisper_tiny',
      name: 'Caption model: Tiny',
      description: 'Fast multilingual caption model for quick drafts.',
      group: 'captions',
      tier: 'cpu',
      installType: 'files',
      licenceShort: 'MIT',
      badge: 'Fastest',
      badgeTone: 'neutral',
      sizeBytesApprox: 77_000_000,
      devNotes: 'SECRET-DEV-NOTE-123',
      requirements: [],
      files: [{ filename: 'ggml-tiny.bin', url: 'https://example.test/tiny.bin' }],
    },
    {
      id: 'wan22_5b',
      name: 'Wan 2.2 5B',
      description: 'Local image-to-video model for short scene clips.',
      group: 'video',
      tier: 'gpu8',
      installType: 'files',
      licenceShort: 'Apache-2.0',
      badge: 'Recommended',
      badgeTone: 'tier',
      sizeBytesApprox: 17_200_000_000,
      devNotes: 'SECRET-DEV-NOTE-456',
      requirements: [{ label: 'Needs ComfyUI engine', itemId: 'comfyui_portable_nvidia' }],
      files: [{ filename: 'wan.bin', url: 'https://example.test/wan.bin' }],
    },
  ];
  snapshot.installed = [];
  snapshot.hardwareTier = 'cpu';
  snapshot.freeSpaceBytes = 50_000_000_000;
  snapshot.defaultModelsFolder = 'D:/models';
  backend.api.models.snapshot = async () => snapshot;
  return backend;
}

describe('Models v2 screen', () => {
  it('shows only presentation fields and keeps developer notes out of the list', async () => {
    setup();
    render(<ModelsPage />);
    expect(await screen.findByText('Caption model: Tiny')).toBeTruthy();
    expect(screen.getByText('Fast multilingual caption model for quick drafts.')).toBeTruthy();
    expect(screen.getByText('77 MB')).toBeTruthy();
    expect(screen.getByText('MIT')).toBeTruthy();
    expect(document.body.textContent).not.toContain('SECRET-DEV-NOTE');
    expect(screen.queryByText('Check link')).toBeNull();
    expect(screen.queryByText('Report broken link')).toBeNull();
  });

  it('opens Save to, queues the item and updates the dock', async () => {
    const backend = setup();
    backend.api.models.download = vi.fn(async () => ({ ok: true }));
    render(<ModelsPage />);
    fireEvent.click(await screen.findByTestId('model-download-whisper_tiny'));
    expect(await screen.findByRole('dialog', { name: 'Save to' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start download' }));
    await waitFor(() => expect(backend.api.models.download).toHaveBeenCalledWith('whisper_tiny'));
    expect(await screen.findByTestId('models-download-dock')).toBeTruthy();
  });

  it('opens technical notes only in the details drawer', async () => {
    setup();
    render(<ModelsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for Caption model: Tiny' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Details' }));
    expect(await screen.findByText('Technical notes')).toBeTruthy();
  });
});
