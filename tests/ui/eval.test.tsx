import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installBackend } from './mock-backend';
import DevEvalPage from '../../src/renderer/pages/DevEvalPage';
import { EVAL_SCRIPTS } from '../../src/core/eval/scripts';

describe('DevEvalPage UI', () => {
  beforeEach(() => {
    installBackend();
  });

  it('lists 10 scripts, runs evaluation, displays regressions, and updates manual review', async () => {
    const backend = installBackend();
    backend.api.eval.scripts = vi.fn(async () => [...EVAL_SCRIPTS]);
    backend.api.eval.runSuite = vi.fn(async () => ({
      id: 'eval-run-1',
      appVersion: '0.2.1',
      createdAt: 1,
      autoPassed: 9,
      autoTotal: 10,
      manualPassed: 0,
      manualFailed: 0,
      scriptResults: [
        {
          scriptId: 'eval-01-explainer',
          title: '01 · Solar Microgrid Explainer',
          passed: false,
          checks: {
            validPictures: true,
            captionsAligned: true,
            audioLoudnessInRange: true,
            noBlackFrames: false,
            correctAspectRatio: true,
            details: ['Detected 1 black frame(s).'],
          },
          sceneCount: 1,
          captionMaxDriftMs: 80,
          loudnessLufs: -16,
          blackFrameCount: 1,
          aspectRatio: '16:9',
        },
      ],
      contactSheet: [
        {
          id: 'cs-nora',
          entityType: 'character' as const,
          name: 'nora',
          tag: '@nora',
          appearances: ['eval-01-explainer'],
          status: 'pending' as const,
          notes: '',
        },
      ],
      regressions: ['Regression in eval-01-explainer vs v0.2.0'],
    }));

    render(<DevEvalPage />);
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText('Fixed Test Scripts (10)')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Run 10-Script Evaluation' }));

    await waitFor(() => {
      expect(screen.getByText('Regressions Detected vs Previous Version')).toBeInTheDocument();
      expect(screen.getByText(/Manual Consistency Review Sheet/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Pass' }));
    await waitFor(() => {
      expect(backend.api.eval.updateReview).toHaveBeenCalled();
    });
  });
});
