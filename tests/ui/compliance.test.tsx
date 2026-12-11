import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LegalPages from '../../src/renderer/pages/LegalPages';
import LicensesPanel from '../../src/renderer/features/LicensesPanel';
import ExportDisclosureCard from '../../src/renderer/components/ExportDisclosureCard';
import PromptTagLinter from '../../src/renderer/components/PromptTagLinter';
import VoiceStudioPage from '../../src/renderer/pages/VoiceStudioPage';
import { YOUTUBE_AI_DISCLOSURE_TEXT } from '../../src/shared/compliance';
import { installBackend, mockClipboard } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('compliance UI', () => {
  it('renders Privacy and Terms placeholders clearly marked for legal review', () => {
    render(<LegalPages />);
    expect(screen.getByTestId('legal-pages-card').textContent).toContain('Placeholder legal text');
    expect(screen.getByTestId('legal-privacy-content').textContent).toContain('Nothing leaves your PC');
    fireEvent.click(screen.getByTestId('legal-tab-terms'));
    expect(screen.getByTestId('legal-terms-content').textContent).toContain('Terms of Service (Placeholder)');
  });

  it('loads generated third-party notices and model licences in LicensesPanel', async () => {
    installBackend();
    render(<LicensesPanel />);
    const table = await screen.findByTestId('licenses-table');
    await waitFor(() => {
      expect(table.textContent).toContain('react');
      expect(table.textContent).toContain('Qwen 2.5 3B Instruct');
      expect(table.textContent).toContain('7-Zip Console');
    });
  });

  it('copies YouTube AI disclosure text and exports attribution', async () => {
    const backend = installBackend();
    const writeText = vi.fn(async () => undefined);
    mockClipboard(writeText);

    render(
      <ExportDisclosureCard
        attributionItems={[
          { kind: 'music', title: 'Track 1', creator: 'Artist', provider: 'FMA', license: 'CC-BY' },
        ]}
      />,
    );

    expect(screen.getByTestId('youtube-ai-disclosure').textContent).toBe(YOUTUBE_AI_DISCLOSURE_TEXT);
    fireEvent.click(screen.getByTestId('copy-ai-disclosure'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(YOUTUBE_AI_DISCLOSURE_TEXT));

    fireEvent.click(screen.getByTestId('export-attribution-btn'));
    await waitFor(() => expect(backend.api.compliance.exportAttribution).toHaveBeenCalled());
    expect(await screen.findByTestId('attribution-export-status')).toBeTruthy();
  });

  it('shows content guard warning in PromptTagLinter for real people or copyrighted characters', () => {
    installBackend();
    render(<PromptTagLinter prompt="Batman meets Taylor Swift" />);
    expect(screen.getByTestId('prompt-content-guard').textContent).toContain('Content guard');
  });

  it('requires first-run and per-use voice cloning consent in VoiceStudioPage', async () => {
    const backend = installBackend();
    const update = vi.fn(async () => undefined);
    render(
      <VoiceStudioPage
        workspace={{
          projectId: 'p1',
          project: {
            id: 'p1',
            title: 'Test',
            format: 'shorts',
            rawScript: '',
            scenes: [],
            cast: [],
            updatedAt: 1,
          },
          loading: false,
          saving: false,
          error: null,
          reload: async () => undefined,
          setProject: () => undefined,
          saveScript: async () => undefined,
          addScene: async () => undefined,
          updateScene: async () => undefined,
          removeScene: async () => undefined,
          reorderScenes: async () => undefined,
        } as never}
        controller={{
          state: await backend.api.settings.get(),
          loading: false,
          error: null,
          update,
        } as never}
      />,
    );

    expect(screen.getByTestId('voice-cloning-consent-warning')).toBeTruthy();
    fireEvent.click(screen.getByTestId('voice-cloning-first-run-checkbox'));
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        voiceCloningConsent: expect.objectContaining({ firstRunAccepted: true }),
      }),
    );
  });
});
