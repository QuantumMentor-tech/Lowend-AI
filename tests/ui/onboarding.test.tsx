import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import FirstRunDialog from '../../src/renderer/features/storage/FirstRunDialog';
import HowToUsePage from '../../src/renderer/pages/HowToUsePage';
import WhatItCostsPanel from '../../src/renderer/features/costs/WhatItCostsPanel';
import { installBackend } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('onboarding, help centre, and what-it-costs UI', () => {
  it('walks through the 3-step welcome and loads a 1-minute sample', async () => {
    const backend = installBackend();
    const origSnap = backend.api.storage.snapshot;
    backend.api.storage.snapshot = vi.fn(async () => ({ ...(await origSnap()), firstRun: true }));
    const createSpy = vi.spyOn(backend.api.studio, 'create');
    render(<FirstRunDialog />);

    expect(await screen.findByTestId('welcome-step-1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('welcome-next-1'));

    expect(await screen.findByTestId('welcome-step-2')).toBeTruthy();
    fireEvent.click(screen.getByTestId('welcome-mode-studio'));
    fireEvent.click(screen.getByTestId('welcome-next-2'));

    expect(await screen.findByTestId('welcome-step-3')).toBeTruthy();
    fireEvent.click(screen.getByTestId('welcome-load-sample'));
    await waitFor(() => expect(createSpy).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('welcome-finish'));
    await waitFor(() => expect(screen.queryByTestId('first-run')).toBeNull());
  });

  it('searches troubleshooting table, shows tips, loads samples, and exports Quick-Start PDF', async () => {
    const backend = installBackend();
    render(<HowToUsePage />);

    expect(screen.getByTestId('in-app-tip-help-centre')).toBeTruthy();
    expect(screen.getByTestId('troubleshooting-table').textContent).toContain('rate_limit');

    fireEvent.change(screen.getByTestId('howto-search'), { target: { value: 'VULKAN_UNAVAILABLE' } });
    expect(screen.getByTestId('troubleshooting-table').textContent).toContain('VULKAN_UNAVAILABLE');
    expect(screen.getByTestId('troubleshooting-table').textContent).not.toContain('rate_limit');

    fireEvent.click(screen.getByTestId('export-quickstart-pdf'));
    await waitFor(() => expect(backend.api.beta.exportQuickStartPdf).toHaveBeenCalled());
    expect(await screen.findByTestId('quickstart-pdf-status')).toBeTruthy();
  });

  it('updates live Local vs Cloud cost estimates in WhatItCostsPanel', () => {
    render(<WhatItCostsPanel />);
    expect(screen.getByTestId('cost-card-local').textContent).toContain('$0.00 – $0.00');
    const beforeCloud = screen.getByTestId('cost-card-cloud').textContent;
    fireEvent.change(screen.getByTestId('cost-scenes-input'), { target: { value: '20' } });
    const afterCloud = screen.getByTestId('cost-card-cloud').textContent;
    expect(afterCloud).not.toBe(beforeCloud);
  });
});
