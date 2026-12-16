import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import type { AiEstimate } from '../../src/shared/providers';
import { installBackend, type BackendOptions } from './mock-backend';

const SCRIPT = '[TITLE: T]\n[CAST: Mara = keeper]\n[IMG: @Mara]\nA quiet night.';

function boot(options: BackendOptions = {}): void {
  installBackend(options);
  document.documentElement.classList.add('dark');
}

beforeEach(() => {
  boot();
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

async function newVideo(): Promise<void> {
  render(<App />);
  await screen.findByLabelText('Script');
}

function typeScript(text: string): void {
  fireEvent.change(screen.getByLabelText('Script'), { target: { value: text } });
}

describe('cost badges', () => {
  it('shows the estimated price next to every paid action', async () => {
    await newVideo();

    const writer = await screen.findByTestId('cost-badge-writer');
    const hook = await screen.findByTestId('cost-badge-hook');
    const improve = await screen.findByTestId('cost-badge-improve');

    for (const badge of [writer, hook, improve]) {
      expect(badge).toHaveAttribute('data-available', 'true');
      expect(badge).toHaveTextContent('≈ $0.0021');
    }
  });

  it('explains itself and disables the action when no provider is configured', async () => {
    const unavailable: AiEstimate = {
      action: 'script-writer',
      offeringId: null,
      provider: null,
      model: null,
      estimate: { amount: 0, currency: 'USD', breakdown: [] },
      available: false,
      reason: 'No enabled llm provider with an API key',
    };
    boot({ estimate: (action) => ({ ...unavailable, action }) });
    await newVideo();

    const badge = await screen.findByTestId('cost-badge-writer');
    expect(badge).toHaveAttribute('data-available', 'false');
    expect(badge).toHaveTextContent('no provider');
    expect(screen.getByTestId('writer-generate')).toBeDisabled();
  });
});

describe('Script Writer', () => {
  it('asks for missing details before sending a request and carries the answers into the draft', async () => {
    await newVideo();
    const write = vi.mocked(window.lowend!.ai.writeScript);
    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'A clock needs fixing.' } });
    fireEvent.click(screen.getByTestId('writer-generate'));
    const review = within(await screen.findByTestId('writer-clarification'));
    expect(write).not.toHaveBeenCalled();
    fireEvent.change(review.getByLabelText(/How long should/), { target: { value: '3' } });
    fireEvent.change(review.getByLabelText(/What tone/), { target: { value: 'suspenseful' } });
    fireEvent.change(review.getByLabelText(/What must happen/), { target: { value: 'Dev must hear the clock strike on the Platform.' } });
    fireEvent.click(review.getByTestId('writer-clarify-write'));
    await screen.findByTestId('writer-result');
    expect(write).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      topic: 'A clock needs fixing.',
      minutes: 3,
      tone: 'suspenseful',
      storyConstraint: 'Dev must hear the clock strike on the Platform.',
    }));
  });

  it('respects the duration and tone in a complete brief without asking for them again', async () => {
    await newVideo();
    const write = vi.mocked(window.lowend!.ai.writeScript);
    const input = 'A one-minute warm fictional story. Scene one is in the Greenhouse. Scene two ends with Dev hearing the clock strike on the Platform.';
    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: input } });
    fireEvent.click(screen.getByTestId('writer-generate'));
    await screen.findByTestId('writer-result');
    expect(screen.queryByTestId('writer-clarification')).not.toBeInTheDocument();
    expect(write).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ topic: input, minutes: 1, tone: 'warm' }));
  });

  it('shows only the unanswered question when a brief already gives duration and tone', async () => {
    await newVideo();
    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'A two-minute calm story about a clock.' } });
    fireEvent.click(screen.getByTestId('writer-generate'));
    const review = within(await screen.findByTestId('writer-clarification'));
    expect(review.getByLabelText(/What must happen/)).toBeVisible();
    expect(review.queryByLabelText(/How long should/)).not.toBeInTheDocument();
    expect(review.queryByLabelText(/What tone/)).not.toBeInTheDocument();
  });
  it('writes a script into the editor and reports the cost', async () => {
    await newVideo();

    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'a lighthouse' } });
    fireEvent.click(screen.getByTestId('writer-generate'));
    fireEvent.click(await screen.findByTestId('writer-clarify-skip'));

    await waitFor(() =>
      expect((screen.getByLabelText('Script') as HTMLTextAreaElement).value).toContain('[TITLE: Generated]'),
    );
    const result = await screen.findByTestId('writer-result');
    expect(result).toHaveTextContent('via openrouter');
    expect(result).toHaveTextContent('$0.0019');
    expect(screen.getByTestId('writer-result')).toHaveTextContent('Script written');
  });

  it('shows the provider error instead of swallowing it', async () => {
    boot({
      writeScript: async () => ({
        ok: false as const,
        error: { code: 'auth', message: 'OpenRouter rejected the key' },
      }),
    });
    await newVideo();

    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('writer-generate'));
    fireEvent.click(await screen.findByTestId('writer-clarify-skip'));

    expect(await screen.findByTestId('writer-error')).toHaveTextContent('OpenRouter rejected the key');
  });
});

describe('AI review', () => {
  it('shows the hook score and suggestions', async () => {
    await newVideo();
    typeScript(SCRIPT);
    fireEvent.click(screen.getByTestId('hook-check'));

    const result = await screen.findByTestId('hook-result');
    expect(result).toHaveTextContent('72');
    expect(result).toHaveTextContent('The opening is clear but not urgent.');
    expect(result).toHaveTextContent('The lamp went out at midnight.');
    expect(result).toHaveTextContent('No concrete image in the first line');
  });

  it('previews the improve diff and only applies it on request', async () => {
    await newVideo();
    typeScript(SCRIPT);
    fireEvent.click(screen.getByTestId('improve-run'));

    const diff = await screen.findByTestId('improve-diff');
    expect(within(diff).getByText(/Old line/)).toBeInTheDocument();
    expect(within(diff).getByText(/New line/)).toBeInTheDocument();
    // Nothing is applied until the user clicks.
    expect((screen.getByLabelText('Script') as HTMLTextAreaElement).value).toBe(SCRIPT);

    fireEvent.click(screen.getByTestId('improve-apply'));
    await waitFor(() => expect((screen.getByLabelText('Script') as HTMLTextAreaElement).value).toBe('Improved script'));
  });

  it('discards a preview without touching the script', async () => {
    await newVideo();
    typeScript(SCRIPT);
    fireEvent.click(screen.getByTestId('improve-run'));
    await screen.findByTestId('improve-diff');

    fireEvent.click(screen.getByTestId('improve-discard'));
    await waitFor(() => expect(screen.queryByTestId('improve-diff')).not.toBeInTheDocument());
    expect((screen.getByLabelText('Script') as HTMLTextAreaElement).value).toBe(SCRIPT);
  });
});

describe('cost ledger', () => {
  it('lists calls with estimate, actual and totals in settings', async () => {
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-settings'));

    expect(await screen.findByTestId('ledger-calls')).toHaveTextContent('1');
    expect(screen.getByTestId('ledger-estimated')).toHaveTextContent('$0.0021');
    expect(screen.getByTestId('ledger-actual')).toHaveTextContent('$0.0019');

    const rows = screen.getAllByTestId('ledger-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('script-writer');
    expect(rows[0]).toHaveTextContent('openrouter');
  });

  it('shows an empty state before any paid call', async () => {
    installBackend({ ledger: { rows: [], totals: { calls: 0, estimated: 0, actual: 0, currency: 'USD' } } });
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-settings'));

    expect(await screen.findByTestId('ledger-empty')).toHaveTextContent('No paid calls yet.');
  });
});
