import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installBackend } from './mock-backend';
import DirectorWorkflowPanel from '../../src/renderer/features/studio/DirectorWorkflowPanel';

describe('DirectorWorkflowPanel UI', () => {
  beforeEach(() => {
    installBackend();
  });

  it('runs Part 1 Story Bible -> Part 2 Approve Entities -> Part 3 Novelise & Chat Diff', async () => {
    const backend = installBackend();
    render(<DirectorWorkflowPanel />);
    const user = userEvent.setup();

    await user.type(screen.getByPlaceholderText('e.g. The Jade Lantern'), 'Jade Lantern');
    await user.click(screen.getByRole('button', { name: 'Generate Story Bible Draft' }));

    await waitFor(() => {
      expect(backend.api.director.generateBible).toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Next: Generate Cast & World (JSON)' }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Next: Generate Cast & World (JSON)' }));

    await waitFor(() => {
      expect(backend.api.director.generateEntities).toHaveBeenCalled();
      expect(
        screen.getByRole('button', {
          name: 'Approve: Create Folders, Master .docx & Register in Consistency Library',
        }),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', {
        name: 'Approve: Create Folders, Master .docx & Register in Consistency Library',
      }),
    );

    await waitFor(() => {
      expect(backend.api.director.approveEntities).toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Novelise Episode (Chunked)' }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Novelise Episode (Chunked)' }));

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
