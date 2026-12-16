import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MusicPanel from '../../src/renderer/features/music/MusicPanel';
import type { Scene } from '../../src/core/script';
import type { MusicPlanView } from '../../src/shared/music';

const scenes = [
  {
    idx: 0,
    chapter: 'Opening',
    narration: 'The door creaked and thunder rolled.',
    dialogue: [],
    characterIds: [],
    placeId: null,
    imgPrompt: '',
    estDurationSec: 6,
  },
  {
    idx: 1,
    chapter: 'Opening',
    narration: 'A gentle breeze.',
    dialogue: [],
    characterIds: [],
    placeId: null,
    imgPrompt: '',
    estDurationSec: 4,
  },
] as unknown as Scene[];

function planView(): MusicPlanView {
  return {
    plan: {
      version: 1,
      projectId: 'p1',
      settings: {
        musicEnabled: true,
        source: 'library',
        mood: 'auto',
        gainDb: -20,
        sfxEnabled: true,
        sfxSource: 'library',
        sfxGainDb: -8,
        fadeSec: 1.2,
        fadeOutSec: 1.2,
        loopMode: 'loop',
        duckUnderVoice: true,
        duckStrength: 50,
        loudnessTargetLufs: -14,
      },
      chapters: [
        {
          chapter: 'Opening',
          sceneIdx: 0,
          scenes: [0, 1],
          mood: 'story',
          trackId: 'm1',
          title: 'Story Bed',
          reason: 'Matched "Story Bed".',
          volumeDb: -20,
          fadeInSec: 1.2,
          fadeOutSec: 1.2,
          loopMode: 'loop',
          duckUnderVoice: true,
          duckStrength: 50,
        },
      ],
      sfx: [{ sceneIdx: 0, trigger: 'door creaked', trackId: 's1', title: 'Door', enabled: true, gainDb: -8 }],
      warnings: [],
    },
    estimate: {
      musicSeconds: 0,
      sfxCount: 0,
      amount: 0,
      currency: 'USD',
      provider: null,
      model: null,
      available: true,
      note: 'Royalty-free library only - no cost.',
    },
    library: {
      tracks: [
        {
          id: 'm1',
          title: 'Story Bed',
          kind: 'music',
          file: 'music/story.mp3',
          path: 'C:/library/music/story.mp3',
          available: true,
          moods: ['story'],
          tags: ['story'],
          durationSec: 60,
          license: { name: 'CC0', url: 'https://example.test/cc0', attribution: '', requiresAttribution: false },
          sourceUrl: 'https://example.test/story.mp3',
          unverified: false,
          generated: false,
        },
        {
          id: 's1',
          title: 'Door',
          kind: 'sfx',
          file: 'sfx/door.mp3',
          path: 'C:/library/sfx/door.mp3',
          available: true,
          moods: [],
          tags: ['door'],
          durationSec: 2,
          license: { name: 'CC0', url: 'https://example.test/cc0', attribution: '', requiresAttribution: false },
          sourceUrl: null,
          unverified: false,
          generated: false,
        },
      ],
      roots: ['C:/library'],
    },
    chapters: [{ chapter: 'Opening', sceneIdx: 0, scenes: [0, 1], mood: 'story', text: 'The door creaked' }],
    cloudReady: false,
  };
}

function install(api: Record<string, unknown>) {
  (window as { lowend?: unknown }).lowend = { music: api } as never;
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as { lowend?: unknown }).lowend;
});

describe('MusicPanel', () => {
  it('renders chapter rows, mood chips, effects and licence list from a saved plan', async () => {
    install({
      state: vi.fn(async () => planView()),
      plan: vi.fn(async () => planView()),
    });
    render(<MusicPanel projectId="p1" scenes={scenes} locked={false} />);

    expect(await screen.findByTestId('music-chapter-0')).toBeTruthy();
    expect(screen.getByTestId('music-track-0')).toBeVisible();
    expect(screen.getByTestId('music-mood-chip-0-horror')).not.toBeVisible();
    fireEvent.click(screen.getByText('Chapter mix settings', { selector: 'summary' }));
    expect(screen.getByTestId('music-mood-chip-0-horror')).toBeVisible();
    expect(screen.getByTestId('music-sfx-enabled-0')).toBeTruthy();
    expect(screen.getByTestId('music-licence-m1')).not.toBeVisible();
    fireEvent.click(screen.getByText('Track sources and licences', { selector: 'summary' }));
    expect(screen.getByTestId('music-licence-m1')).toBeVisible();
    expect(screen.getByTestId('music-export-attribution')).toBeTruthy();
  });

  it('renders the real mix preview when the main process returns audio', async () => {
    const play = vi.fn(async () => undefined);
    vi.stubGlobal(
      'Audio',
      class {
        constructor(public src: string) {}
        play = play;
        pause = vi.fn();
        addEventListener = vi.fn();
      },
    );
    install({
      state: vi.fn(async () => planView()),
      plan: vi.fn(async () => planView()),
      previewMix: vi.fn(async () => ({ ok: true, audioDataUrl: 'data:audio/mpeg;base64,AAA', durationSec: 30 })),
    });
    render(<MusicPanel projectId="p1" scenes={scenes} locked={false} />);
    await screen.findByTestId('music-chapter-0');
    fireEvent.click(screen.getByTestId('music-preview30'));
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(await screen.findByText('Playing a 30 s mix preview.')).toBeTruthy();
  });

  it('reports a failed mix preview without crashing', async () => {
    install({
      state: vi.fn(async () => planView()),
      plan: vi.fn(async () => planView()),
      previewMix: vi.fn(async () => ({ ok: false, audioDataUrl: null, durationSec: 0, error: 'No FFmpeg.' })),
    });
    render(<MusicPanel projectId="p1" scenes={scenes} locked={false} />);
    await screen.findByTestId('music-chapter-0');
    fireEvent.click(screen.getByTestId('music-preview30'));
    expect(await screen.findByText('No FFmpeg.')).toBeTruthy();
  });

  it('saves per-chapter and settings edits through the API', async () => {
    const saved = vi.fn(async () => ({ ok: true }));
    install({
      state: vi.fn(async () => planView()),
      plan: vi.fn(async () => planView()),
      save: saved,
    });
    render(<MusicPanel projectId="p1" scenes={scenes} locked={false} />);
    await screen.findByTestId('music-chapter-0');
    fireEvent.click(screen.getByText('Chapter mix settings', { selector: 'summary' }));
    fireEvent.click(screen.getByTestId('music-mood-chip-0-horror'));
    fireEvent.click(screen.getByTestId('music-source-cloud'));
    await waitFor(() => expect(screen.getByTestId('music-save')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('music-save'));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    const arg = (saved.mock.calls[0] as unknown[])[0] as MusicPlanView['plan'];
    expect(arg.chapters[0].mood).toBe('horror');
    expect(arg.settings.source).toBe('cloud');
  });

  it('plans Local library on selection and keeps unavailable Local AI out of the saved track', async () => {
    const library = planView();
    const imported = { ...library.library.tracks[0]!, id: 'local/clock', title: 'Clock tone' };
    const saved = vi.fn(async () => ({ ok: true }));
    const state = async () => ({ ...library, plan: { ...library.plan,
      settings: { ...library.plan.settings, source: 'my_files' as const },
      chapters: [{ ...library.plan.chapters[0]!, trackId: imported.id, source: 'my_files' as const }],
    }, library: { ...library.library, tracks: [...library.library.tracks, imported] } });
    const plan = vi.fn(async () => library);
    install({ state, plan, save: saved });
    render(<MusicPanel projectId="p1" scenes={scenes} locked={false} />);

    const track = await screen.findByTestId('music-track-0');
    expect(track).toHaveValue(imported.id);
    fireEvent.click(screen.getByTestId('music-source-library'));
    await waitFor(() => expect(track).toHaveValue('m1'));
    expect(plan).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Chapter mix settings', { selector: 'summary' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Music source for Opening' }), { target: { value: 'local_ai' } });
    expect(track).toHaveValue('');
    expect(track).toBeDisabled();
    expect(screen.getByText('Local AI music generation is unavailable.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('music-save'));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({
      chapters: [expect.objectContaining({ source: 'local_ai', trackId: null })],
    })));
  });

  it('shows the locked notice while a build holds the project', async () => {
    install({ state: vi.fn(async () => planView()), plan: vi.fn(async () => planView()) });
    render(<MusicPanel projectId="p1" scenes={scenes} locked />);
    expect(await screen.findByTestId('music-locked')).toBeTruthy();
  });

  it('explains the empty state when there are no scenes', () => {
    install({ state: vi.fn(async () => null), plan: vi.fn(async () => planView()) });
    render(<MusicPanel projectId="p1" scenes={[]} locked={false} />);
    expect(screen.getByText('Build a storyboard to plan music per chapter.')).toBeTruthy();
  });
});
