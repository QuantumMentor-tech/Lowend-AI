import { useState } from 'react';

export interface InAppTipProps {
  id: string;
  title: string;
  body: string;
}

/**
 * Short, dismissible in-app tip banner for key workflows.
 */
export default function InAppTip({ id, title, body }: InAppTipProps) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div
      data-testid={`in-app-tip-${id}`}
      className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs"
    >
      <div>
        <span className="font-semibold text-primary">Tip — {title}: </span>
        <span className="text-text-muted">{body}</span>
      </div>
      <button
        type="button"
        aria-label="Dismiss tip"
        onClick={() => setDismissed(true)}
        className="shrink-0 text-[11px] text-text-muted hover:text-text"
      >
        Dismiss
      </button>
    </div>
  );
}
