import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../src/renderer/App';
import { installBackend } from './mock-backend';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('Pro licence page', () => {
  it('shows free status, activates a key and removes it', async () => {
    installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-pro'));
    expect(await screen.findByTestId('license-status')).toHaveTextContent('Free');
    expect(screen.getByText(/Moving to a new PC/)).toBeTruthy();

    fireEvent.change(screen.getByTestId('license-field'), { target: { value: 'a'.repeat(80) } });
    fireEvent.click(screen.getByTestId('license-activate'));
    await waitFor(() => expect(screen.getByTestId('license-status')).toHaveTextContent('Pro active'));

    fireEvent.click(screen.getByTestId('license-deactivate'));
    await waitFor(() => expect(screen.getByTestId('license-status')).toHaveTextContent('Free'));
  });

  it('keeps free features available and shows the Get Pro help', async () => {
    installBackend();
    render(<App />);
    fireEvent.click(await screen.findByTestId('nav-pro'));
    expect(screen.getByText(/Free features are never locked/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Get Pro' }));
    expect(await screen.findByText(/purchased from the Lowend website/)).toBeTruthy();
  });
});
