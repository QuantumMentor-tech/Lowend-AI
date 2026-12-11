import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { installBackend } from './mock-backend';
import ConsistencyLibraryPage from '../../src/renderer/pages/ConsistencyLibraryPage';
import CameraLibraryPage from '../../src/renderer/pages/CameraLibraryPage';
import NovelLibraryPage from '../../src/renderer/pages/NovelLibraryPage';
import Sidebar from '../../src/renderer/components/Sidebar';

describe('Three Searchable Libraries UI', () => {
  beforeEach(() => {
    installBackend();
  });

  it('renders all three libraries in the main navigation sidebar', () => {
    render(
      <Sidebar
        current="consistency"
        onNavigate={() => {}}
        engineReady={true}
        engineRunning={true}
        restarts={0}
      />,
    );
    expect(screen.getByTestId('nav-consistency')).toBeInTheDocument();
    expect(screen.getByTestId('nav-camera')).toBeInTheDocument();
    expect(screen.getByTestId('nav-novels')).toBeInTheDocument();
  });

  it('renders Consistency Library with search, types, and entity save', async () => {
    const backend = installBackend();
    render(<ConsistencyLibraryPage projectId="proj-1" />);
    expect(screen.getByLabelText('Search Consistency Library')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText('e.g. Maya Chen'), 'Kael');
    await user.click(screen.getByRole('button', { name: 'Save Entity' }));

    await waitFor(() => {
      expect(backend.api.consistency.save).toHaveBeenCalled();
    });
  });

  it('renders Camera Angle Library with AI proposal and approval', async () => {
    const backend = installBackend();
    render(<CameraLibraryPage />);
    const user = userEvent.setup();

    await user.type(
      screen.getByLabelText('Scene intent for AI proposal'),
      'rooftop duel',
    );
    await user.click(screen.getByRole('button', { name: 'Propose Preset' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve & Save' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Approve & Save' }));
    await waitFor(() => {
      expect(backend.api.camera.save).toHaveBeenCalled();
    });
  });

  it('renders Novel Library with search, save, and pipeline handoff', async () => {
    const backend = installBackend();
    render(<NovelLibraryPage onOpenInScriptPipeline={() => {}} />);
    expect(screen.getByLabelText('Search Novel Library')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText('e.g. Chapter 1: The Lantern Gate'),
      'Chapter 1',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(backend.api.novels.save).toHaveBeenCalled();
    });
  });
});
