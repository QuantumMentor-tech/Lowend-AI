import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from '../../src/renderer/App';
import { installBackend } from './mock-backend';
import { GUIDE_TOPICS } from '../../src/renderer/features/howto/topics';

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

async function openGuide() {
  installBackend();
  render(<App />);
  fireEvent.click(await screen.findByTestId('nav-how-to-use'));
  await screen.findByRole('heading', { name: 'How to use', level: 1 });
}

describe('How-to-use guide', () => {
  it('lists all required topics and the five-step quick start', async () => {
    await openGuide();
    expect(GUIDE_TOPICS).toHaveLength(24);
    expect(GUIDE_TOPICS.some((topic) => topic.id === 'build')).toBe(true);
    expect(GUIDE_TOPICS.some((topic) => topic.id === 'studio-mode')).toBe(true);
    for (const topic of GUIDE_TOPICS) {
      expect(screen.getByTestId(`howto-topic-${topic.id}`)).toBeTruthy();
    }
    expect(screen.getByText('Five-step quick start')).toBeTruthy();
    expect(screen.getByText('5. Export and publish')).toBeTruthy();
    expect(screen.getAllByText('Free vs Pro / Cloud').length).toBeGreaterThan(0);
  });

  it('searches topics and switches the article', async () => {
    await openGuide();
    fireEvent.change(screen.getByTestId('howto-search'), { target: { value: 'timeline' } });
    expect(screen.getByTestId('howto-topic-timeline')).toBeTruthy();
    expect(screen.queryByTestId('howto-topic-install')).toBeNull();
    fireEvent.click(screen.getByTestId('howto-topic-timeline'));
    expect(screen.getByText(/Captions, Pictures\/Video, Voice/)).toBeTruthy();
  });
});

