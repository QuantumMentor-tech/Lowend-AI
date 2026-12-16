import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installBackend } from './mock-backend';
import DirectorWorkflowPanel from '../../src/renderer/features/studio/DirectorWorkflowPanel';

describe('DirectorWorkflowPanel UI', () => {
  beforeEach(() => {
    installBackend();
  });

  it('keeps the action to take visible and the exact provider error available', async () => {
    const backend = installBackend();
    const raw = 'HTTP 429 RESOURCE_EXHAUSTED';
    vi.mocked(backend.api.director.generateBible).mockResolvedValueOnce({ ok: false, error: raw });
    render(<DirectorWorkflowPanel />);
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText('e.g. The Jade Lantern'), 'Jade Lantern');
    await user.click(screen.getByRole('button', { name: 'Generate Story Bible Draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The service reached a usage limit');
    expect(screen.getByText(raw)).not.toBeVisible();
    await user.click(screen.getByText('Technical details', { selector: 'summary' }));
    expect(screen.getByText(raw)).toBeVisible();
  });

  it('runs Part 1 Story Bible -> Part 2 Approve Entities -> Part 3 Novelise & Chat Diff', async () => {
    const backend = installBackend();
    render(<DirectorWorkflowPanel />);
    const user = userEvent.setup();

    const model = screen.getByLabelText('Director LLM Model');
    expect(model).not.toBeVisible();
    await user.click(screen.getByText('Writing model settings', { selector: 'summary' }));
    expect(model).toBeVisible();
    await user.type(screen.getByPlaceholderText('e.g. The Jade Lantern'), 'Jade Lantern');
    await user.click(screen.getByRole('button', { name: 'Generate Story Bible Draft' }));

    await waitFor(() => {
      expect(backend.api.director.generateBible).toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Next: Generate Cast & World' }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Next: Generate Cast & World' }));

    await waitFor(() => {
      expect(backend.api.director.generateEntities).toHaveBeenCalled();
      expect(
        screen.getByRole('button', {
          name: 'Approve cast and world',
        }),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {
        name: 'Approve cast and world',
      }),
    );

    await waitFor(() => {
      expect(backend.api.director.approveEntities).toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Novelise Episode' }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Novelise Episode' }));

    await waitFor(() => {
      expect(backend.api.director.noveliseEpisode).toHaveBeenCalled();
      expect(screen.getByLabelText('Targeted edit instruction')).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText('Targeted edit instruction'), 'Add suspense');
    await user.click(screen.getByRole('button', { name: 'Propose Edit' }));

    await waitFor(() => {
      expect(backend.api.director.chatEditNovel).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Apply & Archive Old Version' })).toBeInTheDocument();
    });
  });
});
