import { useEffect, useState } from 'react';
import type { ReleaseNoteEntry } from '../../shared/beta';
import { getApi } from '../lib/bridge';
import Button from './Button';

export interface ReleaseNotesDialogProps {
  open: boolean;
  onClose: () => void;
}

export default function ReleaseNotesDialog({ open, onClose }: ReleaseNotesDialogProps) {
  const api = getApi();
  const [notes, setNotes] = useState<ReleaseNoteEntry[]>([]);
  const [roadmapUrl, setRoadmapUrl] = useState('');
  const [currentVersion, setCurrentVersion] = useState('0.2.0');

  useEffect(() => {
    if (!open) return;
    void api.beta
      .releaseNotes()
      .then((res) => {
        setCurrentVersion(res.currentVersion);
        setNotes(res.notes ?? []);
        setRoadmapUrl(res.roadmapUrl ?? '');
      })
      .catch(() => undefined);
  }, [open, api]);

  if (!open) return null;

  return (
    <div
      data-testid="release-notes-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="What's New"
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
    >
      <div className="w-full max-w-lg rounded-xl border border-border bg-surface p-5 shadow-raised">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-title">What&apos;s New in v{currentVersion}</h2>
          {roadmapUrl && (
            <a
              href={roadmapUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-primary hover:underline"
            >
              Public Roadmap ↗
            </a>
          )}
        </div>
        <div className="mt-3 max-h-64 space-y-3 overflow-y-auto text-xs text-text-muted">
          {notes.map((entry) => (
            <div key={entry.version} className="rounded-lg border border-border/70 bg-background p-3">
              <div className="font-semibold text-text">
                v{entry.version} <span className="font-normal text-text-muted">({entry.date})</span>
              </div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {entry.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" data-testid="release-notes-close" onClick={onClose}>
            Got it
          </Button>
        </div>
      </div>
    </div>
  );
}
