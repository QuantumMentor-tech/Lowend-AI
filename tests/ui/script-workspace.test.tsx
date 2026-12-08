import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../../src/renderer/App';
import type { LowendApi } from '../../src/shared/types';
import { installBackend, mockClipboard } from './mock-backend';

const SCRIPT = [
  '[TITLE: The Lantern]',
  '[CAST: Mara = old keeper]',
  '[CAST: Finn = a boy]',
  '[PLACE: Lighthouse = white tower]',
  '[PLACE: Harbor = small port]',
  '',
  '# Chapter 1',
  '[IMG: @Mara at the @Lighthouse]',
  'Mara climbed the stairs. Wind howled.',
  '@Mara: Another storm.',
  '[IMG: @Finn at the @Harbor]',
  'A boy waited.',
  '@Finn: Hello there friend.',
  '',
  '# Chapter 2',
  'Morning came.',
].join('\n');

beforeEach(() => {
  installBackend();
  document.documentElement.classList.add('dark');
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: LowendApi }).lowend;
});

async function renderCreate(): Promise<void> {
  render(<App />);
  await screen.findByLabelText('Script');
}

function typeScript(text: string): void {
  fireEvent.change(screen.getByLabelText('Script'), { target: { value: text } });
}

async function buildStoryboard(script: string): Promise<HTMLElement[]> {
  await renderCreate();
  typeScript(script);
  const build = screen.getByTestId('build-storyboard');
  await waitFor(() => expect(build).not.toBeDisabled());
  fireEvent.click(build);
  return screen.findAllByTestId('scene-card');
}

describe('create page', () => {
  it('offers the five creation modes and four video presets', async () => {
    await renderCreate();

    const mode = screen.getByLabelText('Mode') as HTMLSelectElement;
    expect(
      within(mode)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Single video', 'Season', 'Kids Rhyme', 'Short film / movie', 'Micro-drama series']);

    const preset = screen.getByLabelText('Video type') as HTMLSelectElement;
    expect(
      within(preset)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Sleep / Bedtime', 'Short Story', 'Horror / Mystery', 'Vertical Short']);
  });

  it('shows live word count, duration and scene count while typing', async () => {
    await renderCreate();
    typeScript('[TITLE: T]\n[IMG: x]\nOne two three four five six.');
    await waitFor(() => expect(screen.getByTestId('stats')).toHaveTextContent('6 words · about 0:02 · 1 scenes'));
  });

  it('explains season mode and the selected aspect ratio', async () => {
    await renderCreate();
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: 'season' } });
    expect(await screen.findByText(/paste the cast block and the episode script/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Video type'), { target: { value: 'vertical' } });
    expect(await screen.findByText(/Shape: 9:16/)).toBeInTheDocument();
  });

  it('flags a broken tag and applies the one-click fix', async () => {
    await renderCreate();
    typeScript('[TITLE: Hello\n[IMG: x]\nWords here.');

    const fix = await screen.findByRole('button', { name: 'Fix: Rewrite as [TITLE: Hello]' });
    fireEvent.click(fix);

    await waitFor(() =>
      expect((screen.getByLabelText('Script') as HTMLTextAreaElement).value.startsWith('[TITLE: Hello]\n')).toBe(true),
    );
    expect(screen.getByText('No problems found.')).toBeInTheDocument();
  });

  it('reports the Script Doctor summary for a messy script', async () => {
    await renderCreate();
    typeScript('[IMG: @Nobody here]\nNarration.');

    await waitFor(() => {
      const diagnostics = screen.getAllByTestId('diagnostic');
      expect(diagnostics.length).toBeGreaterThan(0);
    });
    const codes = screen.getAllByTestId('diagnostic').map((d) => d.getAttribute('data-code'));
    expect(codes).toContain('missing-title');
    expect(codes).toContain('unknown-name');
  });

  it('copies the single and the season AI prompt', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    mockClipboard(writeText);
    await renderCreate();

    fireEvent.click(screen.getByTestId('copy-prompt-single'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain('[CAST: Name = ');
    expect(await screen.findByRole('status')).toHaveTextContent('Prompt copied');

    fireEvent.click(screen.getByTestId('copy-prompt-season'));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(writeText.mock.calls[1][0]).toContain('BLOCK 1');
    expect(writeText.mock.calls[1][0]).toContain('BLOCK 2');
  });

  it('falls back to a selectable preview when the clipboard fails', async () => {
    mockClipboard(() => Promise.reject(new Error('denied')));
    await renderCreate();

    fireEvent.click(screen.getByTestId('copy-prompt-single'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not copy automatically');
    expect((within(alert).getByLabelText('Prompt text') as HTMLTextAreaElement).value).toContain('FORMAT RULES');
  });

  it('disables Build storyboard until the script produces a scene', async () => {
    await renderCreate();
    expect(screen.getByTestId('build-storyboard')).toBeDisabled();

    typeScript('[IMG: x]\nSome narration.');
    await waitFor(() => expect(screen.getByTestId('build-storyboard')).not.toBeDisabled());
  });

  it('keeps the storyboard stage clickable and unlocks it after a build', async () => {
    await renderCreate();
    expect(screen.getByTestId('stage-storyboard')).toHaveAttribute('data-status', 'locked');

    typeScript('[IMG: x]\nSome narration.');
    await waitFor(() => expect(screen.getByTestId('build-storyboard')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('build-storyboard'));
    await waitFor(() => expect(screen.getByTestId('stage-storyboard')).not.toHaveAttribute('data-status', 'locked'));
  });
});

describe('storyboard', () => {
  it('shows one card per scene with text, prompt, duration and tags', async () => {
    const cards = await buildStoryboard(SCRIPT);
    expect(cards).toHaveLength(3);

    const first = cards[0];
    expect(within(first).getByLabelText('Narration')).toHaveValue('Mara climbed the stairs. Wind howled.');
    expect(within(first).getByLabelText('Image prompt')).toHaveValue('@Mara at the @Lighthouse');
    expect(within(first).getByText('Mara')).toBeInTheDocument();
    expect(within(first).getByText('Lighthouse')).toBeInTheDocument();
    expect(within(first).getByTestId('scene-duration')).toHaveTextContent('0:03');
  });

  it('reorders scenes', async () => {
    await buildStoryboard(SCRIPT);
    fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[0]);

    const cards = screen.getAllByTestId('scene-card');
    expect(within(cards[0]).getByLabelText('Narration')).toHaveValue('A boy waited.');
    expect(within(cards[1]).getByLabelText('Narration')).toHaveValue('Mara climbed the stairs. Wind howled.');
  });

  it('merges a scene with the next one', async () => {
    await buildStoryboard(SCRIPT);
    fireEvent.click(screen.getAllByRole('button', { name: 'Merge with next' })[0]);

    const cards = screen.getAllByTestId('scene-card');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByLabelText('Narration')).toHaveValue(
      'Mara climbed the stairs. Wind howled. A boy waited.',
    );
  });

  it('splits a scene at a sentence boundary', async () => {
    await buildStoryboard('[IMG: x]\nAlpha beta. Gamma delta.');
    fireEvent.click(screen.getByRole('button', { name: 'Split at cursor' }));

    const cards = screen.getAllByTestId('scene-card');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByLabelText('Narration')).toHaveValue('Alpha beta.');
    expect(within(cards[1]).getByLabelText('Narration')).toHaveValue('Gamma delta.');
  });

  it('deletes a scene', async () => {
    await buildStoryboard(SCRIPT);
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    expect(screen.getAllByTestId('scene-card')).toHaveLength(2);
  });

  it('edits narration, keeps trailing spaces and warns past 25 s', async () => {
    await buildStoryboard('[IMG: x]\nOne.');
    const box = within(screen.getAllByTestId('scene-card')[0]).getByLabelText('Narration');
    const text = Array.from({ length: 75 }, () => 'w').join(' ');

    fireEvent.change(box, { target: { value: `${text} ` } });
    expect(box).toHaveValue(`${text} `);
    expect(screen.getByText(/Over 25 s/)).toBeInTheDocument();
  });

  it('edits the image prompt and its tags', async () => {
    await buildStoryboard('[CAST: Mara = x]\n[PLACE: Lighthouse = y]\n[IMG: @Mara at @Lighthouse]\nHi.');
    const card = screen.getAllByTestId('scene-card')[0];
    expect(within(card).getByText('Lighthouse')).toBeInTheDocument();

    fireEvent.change(within(card).getByLabelText('Image prompt'), { target: { value: 'empty street' } });
    await waitFor(() =>
      expect(within(screen.getAllByTestId('scene-card')[0]).getByLabelText('Image prompt')).toHaveValue('empty street'),
    );
    expect(within(screen.getAllByTestId('scene-card')[0]).queryByText('Lighthouse')).not.toBeInTheDocument();
  });

  it('sends the storyboard back to the script box', async () => {
    await buildStoryboard(SCRIPT);
    fireEvent.change(screen.getAllByLabelText('Narration')[0], { target: { value: 'Changed text.' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Send back to script' }).at(-1)!);
    fireEvent.click(screen.getByTestId('stage-script'));

    const script = (screen.getByLabelText('Script') as HTMLTextAreaElement).value;
    expect(script).toContain('[IMG: @Mara at the @Lighthouse]\nChanged text.');
  });

  it('keeps the script and storyboard when navigating away and back', async () => {
    await buildStoryboard(SCRIPT);
    fireEvent.click(screen.getByTestId('nav-settings'));
    await screen.findByRole('heading', { name: 'Settings' });
    fireEvent.click(screen.getByTestId('nav-new-video'));

    await waitFor(() => expect(screen.getAllByTestId('scene-card')).toHaveLength(3));
  });
});
