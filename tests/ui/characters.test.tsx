import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import type { CharacterStudioSnapshot, EntityAsset } from '../../src/shared/characters';
import { installBackend, type Backend } from './mock-backend';

const THUMB =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function asset(overrides: Partial<EntityAsset>): EntityAsset {
  return {
    id: 'a1',
    entityId: 'e1',
    projectId: 'demo',
    type: 'character',
    scope: 'project',
    kind: 'portrait',
    variant: 'candidate-1',
    path: '/out/a.png',
    provider: 'fal',
    model: 'fal-ai/flux/schnell',
    prompt: 'p',
    width: null,
    height: null,
    createdAt: 1,
    thumbDataUrl: THUMB,
    ...overrides,
  };
}

const SNAPSHOT: CharacterStudioSnapshot = {
  projectId: 'demo',
  characters: [
    {
      profile: {
        id: 'e1',
        projectId: 'demo',
        type: 'character',
        name: 'Mara',
        description: 'a keeper with a grey braid',
        scope: 'project',
        seasonId: null,
        placeKind: null,
        photoPath: null,
        createdAt: 1,
        updatedAt: 1,
      },
      assets: [
        asset({ id: 'c1', variant: 'candidate-1', provider: 'fal', model: 'fal-ai/flux/schnell' }),
        asset({ id: 'c2', variant: 'candidate-2', provider: 'openrouter', model: 'seedream-4.5' }),
        asset({ id: 'f1', kind: 'face', variant: 'neutral', provider: 'fal', model: 'fal-ai/flux-pro/kontext' }),
      ],
    },
  ],
  places: [
    {
      profile: {
        id: 'p1',
        projectId: 'demo',
        type: 'place',
        name: 'Harbor',
        description: 'a small outdoor harbor',
        scope: 'project',
        seasonId: null,
        placeKind: 'outdoor',
        photoPath: null,
        createdAt: 1,
        updatedAt: 1,
      },
      assets: [asset({ id: 'pl1', entityId: 'p1', type: 'place', kind: 'place-sheet', variant: 'angle-1' })],
    },
  ],
  imageReady: true,
  referenceReady: true,
  contactSheet: [
    {
      sceneIdx: 0,
      path: '/out/scene-1.png',
      source: 'ai',
      provider: 'fal',
      model: 'fal-ai/flux-pro/kontext',
      thumbDataUrl: THUMB,
    },
  ],
};

let backend: Backend;

beforeEach(() => {
  backend = installBackend({ snapshot: async () => SNAPSHOT });
  document.documentElement.classList.add('dark');
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

async function openStudio(): Promise<void> {
  render(<App />);
  fireEvent.click(await screen.findByTestId('nav-cast'));
  await screen.findByTestId('character-Mara');
}

describe('Character Studio', () => {
  it('shows portraits, sheets and places with their own provider/model', async () => {
    await openStudio();
    const mara = screen.getByTestId('character-Mara');
    expect(within(mara).getByText('a keeper with a grey braid')).toBeInTheDocument();
    expect(screen.getByTestId('candidate-Mara-candidate-1')).toHaveTextContent('fal-ai/flux/schnell');
    expect(screen.getByTestId('candidate-Mara-candidate-2')).toHaveTextContent('openrouter');
    expect(screen.getByTestId('face-neutral')).toHaveTextContent('kontext');
    expect(screen.getByTestId('place-Harbor')).toHaveTextContent('outdoor');
    expect(screen.getByTestId('angle-angle-1')).toBeInTheDocument();
  });

  it('queues portraits, sheets and place sheets with the right action', async () => {
    await openStudio();

    fireEvent.click(screen.getByTestId('generate-portraits-Mara'));
    await waitFor(() =>
      expect(backend.api.characters.generate).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: 'e1', action: 'portraits' }),
      ),
    );

    fireEvent.click(screen.getByTestId('generate-sheet-Mara'));
    await waitFor(() =>
      expect(backend.api.characters.generate).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: 'e1', action: 'sheet' }),
      ),
    );

    fireEvent.click(screen.getByTestId('generate-place-Harbor'));
    await waitFor(() =>
      expect(backend.api.characters.generate).toHaveBeenCalledWith(
        expect.objectContaining({ entityId: 'p1', action: 'place-sheet' }),
      ),
    );
  });

  it('picks a candidate portrait and promotes to season/library', async () => {
    await openStudio();

    fireEvent.click(screen.getByTestId('pick-Mara-candidate-2'));
    await waitFor(() => expect(backend.api.characters.pick).toHaveBeenCalledWith('e1', 'c2'));

    fireEvent.click(screen.getByTestId('promote-season-Mara'));
    await waitFor(() =>
      expect(backend.api.characters.promote).toHaveBeenCalledWith(
        expect.objectContaining({ profileId: 'e1', scope: 'season' }),
      ),
    );

    fireEvent.click(screen.getByTestId('promote-library-Mara'));
    await waitFor(() =>
      expect(backend.api.characters.promote).toHaveBeenCalledWith(
        expect.objectContaining({ profileId: 'e1', scope: 'library' }),
      ),
    );
  });

  it('regenerates a single sheet picture', async () => {
    await openStudio();
    fireEvent.click(screen.getByTestId('regen-face-neutral'));
    await waitFor(() => expect(backend.api.characters.regenerate).toHaveBeenCalledWith('f1'));
  });

  it('shows the contact sheet for consistency checks', async () => {
    await openStudio();
    const sheet = await screen.findByTestId('contact-sheet');
    expect(within(sheet).getByText('Scene 1')).toBeInTheDocument();
    expect(within(sheet).getByText(/fal-ai\/flux-pro\/kontext/)).toBeInTheDocument();
  });

  it('explains when no image provider is configured', async () => {
    installBackend({ snapshot: async () => ({ ...SNAPSHOT, imageReady: false, referenceReady: false }) });
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-cast'));
    expect(await screen.findByTestId('characters-no-image')).toHaveTextContent('No image provider');
  });
});
