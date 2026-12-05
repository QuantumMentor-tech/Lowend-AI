import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import TimelineEditor from '../../src/renderer/features/render/TimelineEditor';
import ShortsPanel from '../../src/renderer/features/render/ShortsPanel';
import DubbingPanel from '../../src/renderer/features/narration/DubbingPanel';
import type { ScriptWorkspace } from '../../src/renderer/features/script/useScriptWorkspace';

const workspace = {
  projectId: 'p1',
  project: {
    title: 'The Other Wife',
    scenes: [
      { idx: 0, chapter: 'Opening', narration: 'The town wakes up slowly.', dialogue: [], characterIds: [], placeId: null, imgPrompt: '' },
      { idx: 1, chapter: 'Secret', narration: 'A door opens in the dark.', dialogue: [], characterIds: [], placeId: null, imgPrompt: '' },
    ],
  },
} as unknown as ScriptWorkspace;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('timeline editor, Shorts and dubbing', () => {
  it('renders the six tracks, playhead preview and check/fix panel', () => {
    render(<TimelineEditor workspace={workspace} />);
    for (const track of ['Captions', 'Pictures / Video', 'Voice', 'Clip audio', 'SFX', 'Music']) {
      expect(screen.getByText(track)).toBeTruthy();
    }
    expect(screen.getByTestId('timeline-clip-picture-0')).toBeTruthy();
    expect(screen.getByTestId('timeline-check')).toBeTruthy();
    expect(screen.getByText('Live preview')).toBeTruthy();
  });

  it('plans 3/5/7/10 Shorts and gates dubbing on consent', () => {
    render(<ShortsPanel projectTitle="The Other Wife" />);
    const count = screen.getByTestId('shorts-count') as HTMLSelectElement;
    expect(Array.from(count.options).map((option) => option.value)).toEqual(['3', '5', '7', '10']);
    fireEvent.change(count, { target: { value: '7' } });
    expect(screen.getAllByText(/part \d+/)).toHaveLength(7);

    render(<DubbingPanel narratorVoice="Aria" />);
    const plan = screen.getByRole('button', { name: 'Plan dubbing' });
    expect(plan).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Spanish'));
    fireEvent.click(screen.getByLabelText('A multilingual voice model is installed'));
    fireEvent.click(screen.getByLabelText(/permission from the voice owner/));
    expect(plan).not.toBeDisabled();
  });
});
