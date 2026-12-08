import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import StageStepper from '../../src/renderer/features/script/StageStepper';
import { getStageStatus } from '../../src/core/flow/status';

const statuses = getStageStatus({
  script: '[IMG: room]\nNarrator: Hello.',
  scenes: 1,
  cast: 0,
  places: 0,
  voice: null,
  voiceEngineAvailable: true,
  picturesReady: 0,
  picturesTotal: 1,
});

describe('StageStepper', () => {
  it('renders all eight stages with status and autosave', () => {
    render(<StageStepper current="script" statuses={statuses} savedAt={Date.now()} onStage={() => undefined} />);
    for (const stage of ['script', 'voice', 'look', 'cast', 'places', 'storyboard', 'music', 'build']) {
      expect(screen.getByTestId(`stage-${stage}`)).toBeTruthy();
    }
    expect(screen.getByTestId('stage-script')).toHaveAttribute('data-status', 'done');
    expect(screen.getByTestId('stage-storyboard')).toHaveAttribute('data-status', 'in_progress');
    expect(screen.getByTestId('stage-autosave')).toHaveTextContent('Autosaved');
    expect(screen.getByTestId('stage-back')).toBeDisabled();
  });

  it('supports click, Back/Next and arrow-key navigation', () => {
    const onStage = vi.fn();
    render(<StageStepper current="script" statuses={statuses} savedAt={null} onStage={onStage} />);
    fireEvent.click(screen.getByTestId('stage-storyboard'));
    expect(onStage).toHaveBeenCalledWith('storyboard');
    fireEvent.click(screen.getByTestId('stage-next'));
    expect(onStage).toHaveBeenCalledWith('voice');
    fireEvent.keyDown(screen.getByTestId('stage-stepper').querySelector('nav')!, { key: 'ArrowRight' });
    expect(onStage).toHaveBeenCalledWith('voice');
  });

  it('makes locked stages clickable instead of dead', () => {
    const locked = getStageStatus({ script: '', scenes: 0, cast: 0, places: 0, voice: null });
    const onStage = vi.fn();
    render(<StageStepper current="script" statuses={locked} savedAt={null} onStage={onStage} />);
    expect(screen.getByTestId('stage-storyboard')).toHaveAttribute('data-status', 'locked');
    fireEvent.click(screen.getByTestId('stage-storyboard'));
    expect(onStage).toHaveBeenCalledWith('storyboard');
  });
});
