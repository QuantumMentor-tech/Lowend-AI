import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installBackend } from './mock-backend';
import ScreeningRoomPage from '../../src/renderer/pages/ScreeningRoomPage';
import { useScriptWorkspace } from '../../src/renderer/features/script/useScriptWorkspace';
import type { ScreeningEpisode } from '../../src/shared/screening';

function Harness() {
  const workspace = useScriptWorkspace();
  return <ScreeningRoomPage workspace={workspace} />;
}

const SAMPLE_EPISODE: ScreeningEpisode = {
  id: 'scr-1',
  projectId: 'p1',
  seasonNumber: 1,
  episodeNumber: 1,
  title: 'Lantern Gate',
  approved: false,
  approvedAt: null,
  modelId: 'gemini-omni-1.2-flash',
  stitchedVideoPath: 'C:/data/ep1.mp4',
  timeline: null,
  createdAt: 1,
  updatedAt: 1,
  scenes: [
    {
      sceneIndex: 1,
      title: 'Courtyard',
      prompt: 'Lanterns glow.',
      approved: false,
      activeTakeId: 'take-1',
      takes: [
        {
          takeId: 'take-1',
          takeNumber: 1,
          clipPath: 'C:/data/s1_t1.mp4',
          lastFramePath: null,
          provider: 'gemini',
          modelId: 'gemini-omni-1.2-flash',
          durationSec: 5,
          compiledRequest: {},
          createdAt: 1,
        },
        {
          takeId: 'take-2',
          takeNumber: 2,
          clipPath: 'C:/data/s1_t2.mp4',
          lastFramePath: null,
          provider: 'gemini',
          modelId: 'gemini-omni-1.2-flash',
          durationSec: 5,
          compiledRequest: {},
          createdAt: 2,
        },
      ],
    },
  ],
};

describe('ScreeningRoomPage & Reserved Editor Tab', () => {
  beforeEach(() => {
    installBackend();
  });

  it('lists episodes, approves/regenerates scenes, compares takes, approves episode, and opens Editor tab', async () => {
    const backend = installBackend();
    backend.api.screening.list = vi.fn(async () => [SAMPLE_EPISODE]);
    backend.api.screening.approveScene = vi.fn(async () => ({
      ok: true,
      episode: {
        ...SAMPLE_EPISODE,
        scenes: [{ ...SAMPLE_EPISODE.scenes[0]!, approved: true }],
      },
    }));
    backend.api.screening.approveEpisode = vi.fn(async () => ({
      ok: true,
      episode: { ...SAMPLE_EPISODE, approved: true },
    }));

    render(<Harness />);
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText(/S1E1 · Lantern Gate/)).toBeInTheDocument();
      expect(screen.getByText(/Compare Takes Side by Side/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Approve Scene' }));
    await waitFor(() => expect(backend.api.screening.approveScene).toHaveBeenCalled());

    await user.click(screen.getByRole('button', { name: 'Mark Episode Approved' }));
    await waitFor(() => expect(backend.api.screening.approveEpisode).toHaveBeenCalled());

    await user.click(screen.getByRole('button', { name: 'Editor (Timeline)' }));
    await waitFor(() => {
      expect(screen.getByText(/Reserved Editor — Stable Timeline JSON Contract/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Export Timeline JSON' }));
    await waitFor(() => expect(backend.api.screening.exportTimelineJson).toHaveBeenCalled());
  });
});
