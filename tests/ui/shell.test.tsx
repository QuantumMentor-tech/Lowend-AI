import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import { DEMO_JOB_ID } from '../../src/core/jobs/definitions';
import type { LowendApi } from '../../src/shared/types';
import { installBackend, makeJob, type Backend } from './mock-backend';

let backend: Backend;

beforeEach(() => {
  backend = installBackend();
  document.documentElement.classList.add('dark');
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

async function openPage(pageId: string): Promise<void> {
  fireEvent.click(await screen.findByTestId(`nav-${pageId}`));
}

describe('layout shell', () => {
  it('shows the thirteen sidebar destinations and opens the create page by default', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'New video' });

    for (const label of [
      'New video',
      'Projects',
      'Seasons',
      'Characters',
      'Voice Studio',
      'Models',
      'Cloud accounts',
      'Cost ledger',
      'Pro',
      'Setup',
      'Settings',
      'How to use',
      'Batch',
    ]) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'New video' })).toHaveAttribute('aria-current', 'page');
  });

  it('navigates between pages and remembers the last page in settings', async () => {
    render(<App />);
    await openPage('projects');
    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeInTheDocument();

    await openPage('seasons');
    expect(await screen.findByRole('heading', { name: 'Seasons', level: 1 })).toBeInTheDocument();
    expect(backend.settings.lastPage).toBe('seasons');

    await openPage('how-to-use');
    expect(await screen.findByRole('heading', { name: 'How to use' })).toBeInTheDocument();
  });

  it('shows the worker state in the sidebar footer', async () => {
    render(<App />);
    expect(await screen.findByText('Worker online')).toBeInTheDocument();
    expect(screen.getByText('Restarts: 0')).toBeInTheDocument();
  });
});

describe('settings page', () => {
  it('defaults to dark and switches to light', async () => {
    render(<App />);
    await openPage('settings');
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    fireEvent.click(screen.getByTestId('theme-light'));
    await waitFor(() => expect(backend.settings.theme).toBe('light'));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(false));

    fireEvent.click(screen.getByTestId('theme-dark'));
    await waitFor(() => expect(document.documentElement.classList.contains('dark')).toBe(true));
  });

  it('shows and changes the output folder', async () => {
    render(<App />);
    await openPage('settings');
    expect(await screen.findByTestId('output-dir')).toHaveTextContent('C:/out');

    fireEvent.click(screen.getByTestId('choose-output-dir'));
    await waitFor(() => expect(screen.getByTestId('output-dir')).toHaveTextContent('D:/chosen'));
  });

  it('saves an API key and shows only its masked hint', async () => {
    render(<App />);
    await openPage('settings');
    const input = (await screen.findByTestId('key-input-openai')) as HTMLInputElement;
    const row = screen.getByTestId('provider-openai');
    expect(within(row).getByTestId('provider-status-openai')).toHaveTextContent('Not saved');

    fireEvent.change(input, { target: { value: 'sk-test-1234567890abcd' } });
    fireEvent.click(screen.getByTestId('key-save-openai'));

    await waitFor(() => expect(within(row).getByTestId('provider-status-openai')).toHaveTextContent('Saved ••••abcd'));
    expect((screen.getByTestId('key-input-openai') as HTMLInputElement).value).toBe('');
    expect(within(row).getByText('Key saved and encrypted.')).toBeInTheDocument();
  });

  it('runs the stubbed connection test', async () => {
    render(<App />);
    await openPage('settings');
    await screen.findByTestId('key-input-openai');
    fireEvent.change(screen.getByTestId('key-input-openai'), { target: { value: 'sk-test-1234567890abcd' } });
    fireEvent.click(screen.getByTestId('key-save-openai'));
    await waitFor(() => expect(screen.getByTestId('provider-status-openai')).toHaveTextContent('Saved'));

    fireEvent.click(screen.getByTestId('key-test-openai'));
    expect(await screen.findByText('Connection OK in 42 ms')).toBeInTheDocument();
  });

  it('rejects a key that is too short', async () => {
    render(<App />);
    await openPage('settings');
    fireEvent.change(await screen.findByTestId('key-input-openai'), { target: { value: 'short' } });
    fireEvent.click(screen.getByTestId('key-save-openai'));
    expect(await screen.findByText('That key looks too short. Paste the full key.')).toBeInTheDocument();
  });
});

describe('demo job panel', () => {
  it('starts the ten-step demo job from the setup page', async () => {
    render(<App />);
    await openPage('setup');
    fireEvent.click(await screen.findByTestId('demo-start'));
    await waitFor(() =>
      expect(backend.api.jobs.start).toHaveBeenCalledWith({ kind: DEMO_JOB_ID, params: expect.any(Object) }),
    );
  });

  it('renders live progress and pause/resume controls from worker events', async () => {
    render(<App />);
    await openPage('setup');
    await screen.findByTestId('demo-start');

    backend.emitJob({ type: 'job-created', job: makeJob(), at: Date.now() });

    const bar = await screen.findByTestId('job-progress');
    expect(bar).toHaveAttribute('data-progress', '40');
    expect(screen.getByTestId('job-status')).toHaveAttribute('data-status', 'running');
    expect(screen.getByTestId('demo-pause')).toBeEnabled();

    backend.emitJob({
      type: 'job-updated',
      job: makeJob({ status: 'paused', progress: 40 }),
      at: Date.now(),
    });
    await waitFor(() => expect(screen.getByTestId('job-status')).toHaveAttribute('data-status', 'paused'));
    expect(screen.getByTestId('demo-resume')).toBeEnabled();

    fireEvent.click(screen.getByTestId('demo-resume'));
    await waitFor(() => expect(backend.api.jobs.resume).toHaveBeenCalledWith('job-1'));
  });

  it('shows a recovery banner after a restart', async () => {
    render(<App />);
    await openPage('setup');
    await screen.findByTestId('demo-start');
    backend.emitJob({ type: 'recovered', job: makeJob({ recoveredCount: 1 }), at: Date.now() });
    expect(await screen.findByTestId('job-recovered')).toHaveTextContent('Recovered 1 time(s)');
  });
});
