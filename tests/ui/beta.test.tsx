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

describe('beta feedback, telemetry, and release notes UI', () => {
  it('opens Feedback dialog, shows roadmap link, attaches screenshot/diagnostics, and submits', async () => {
    const backend = installBackend();
    render(<App />);

    fireEvent.click(await screen.findByTestId('feedback-open-btn'));
    expect(await screen.findByTestId('feedback-dialog')).toBeTruthy();
    expect(screen.getByTestId('public-roadmap-link').getAttribute('href')).toContain('milestones');

    fireEvent.click(screen.getByTestId('feedback-capture-screenshot'));
    await waitFor(() => expect(backend.api.beta.captureScreenshot).toHaveBeenCalled());

    fireEvent.change(screen.getByTestId('feedback-message'), { target: { value: 'Timeline stuttered' } });
    fireEvent.click(screen.getByTestId('feedback-submit'));
    await waitFor(() =>
      expect(backend.api.beta.submitFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Timeline stuttered', includeDiagnostics: true }),
      ),
    );
  });

  it('generates ready-to-send capability mismatch and broken link issue text', async () => {
    installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('feedback-open-btn'));

    fireEvent.click(screen.getByTestId('feedback-tab-capability'));
    fireEvent.change(screen.getByTestId('cap-model-id'), { target: { value: 'veo-3' } });
    fireEvent.change(screen.getByTestId('cap-expected'), { target: { value: '3 reference images' } });
    fireEvent.change(screen.getByTestId('cap-observed'), { target: { value: 'Only 1 attached' } });
    fireEvent.click(screen.getByTestId('cap-generate-btn'));
    expect((await screen.findByTestId('capability-issue-output')).textContent).toContain('veo-3');

    fireEvent.click(screen.getByTestId('feedback-tab-broken-link'));
    fireEvent.change(screen.getByTestId('broken-link-model-id'), { target: { value: 'qwen-3b' } });
    fireEvent.change(screen.getByTestId('broken-link-url'), { target: { value: 'https://example.test/404' } });
    fireEvent.click(screen.getByTestId('broken-link-generate-btn'));
    expect((await screen.findByTestId('broken-link-issue-output')).textContent).toContain('https://example.test/404');
  });

  it('shows Release Notes dialog after an update and records lastSeenVersion', async () => {
    const backend = installBackend();
    const updateSpy = vi.spyOn(backend.api.settings, 'update');
    const origGet = backend.api.settings.get;
    backend.api.settings.get = vi.fn(async () => {
      const s = await origGet();
      return { ...s, settings: { ...s.settings, lastSeenVersion: '0.1.0' } };
    });
    render(<App />);

    expect(await screen.findByTestId('release-notes-dialog')).toBeTruthy();
    fireEvent.click(screen.getByTestId('release-notes-close'));
    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ lastSeenVersion: '0.2.0' }),
      ),
    );
  });

  it('exposes opt-in anonymous usage counters toggle in Settings', async () => {
    installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-settings'));
    const checkbox = (await screen.findByTestId('settings-usage-telemetry')) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
  });
});
