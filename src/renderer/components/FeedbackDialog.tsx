import { useEffect, useState } from 'react';
import { getApi } from '../lib/bridge';
import Button from './Button';

type FeedbackTab = 'feedback' | 'capability' | 'broken-link';

export interface FeedbackDialogProps {
  open: boolean;
  onClose: () => void;
  initialTab?: FeedbackTab;
}

export default function FeedbackDialog({ open, onClose, initialTab = 'feedback' }: FeedbackDialogProps) {
  const api = getApi();
  const [tab, setTab] = useState<FeedbackTab>(initialTab);
  const [roadmapUrl, setRoadmapUrl] = useState('https://github.com/lowend-ai/lowend-ai-video/milestones');

  // General feedback state
  const [message, setMessage] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Capability mismatch state
  const [capModelId, setCapModelId] = useState('');
  const [capExpected, setCapExpected] = useState('');
  const [capObserved, setCapObserved] = useState('');
  const [capIssueText, setCapIssueText] = useState('');

  // Broken link state
  const [linkModelId, setLinkModelId] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');
  const [linkIssueText, setLinkIssueText] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    void api.beta
      .releaseNotes()
      .then((res) => {
        if (res.roadmapUrl) setRoadmapUrl(res.roadmapUrl);
      })
      .catch(() => undefined);
  }, [open, initialTab, api]);

  if (!open) return null;

  const captureScreenshot = async () => {
    const res = await api.beta.captureScreenshot();
    if (res.ok && res.dataUrl) {
      setScreenshotDataUrl(res.dataUrl);
      setStatus('Screenshot attached.');
    } else {
      setStatus(res.error ?? 'Could not capture screenshot.');
    }
  };

  const submitFeedback = async () => {
    const res = await api.beta.submitFeedback({
      message,
      includeDiagnostics,
      screenshotDataUrl,
    });
    if (res.ok) {
      setStatus(`Feedback bundle saved (secrets removed): ${res.bundlePath ?? 'done'}`);
      setMessage('');
    } else {
      setStatus(res.error ?? 'Could not save feedback.');
    }
  };

  const generateCapabilityIssue = async () => {
    const res = await api.beta.reportCapabilityMismatch({
      modelId: capModelId,
      expectedCapability: capExpected,
      observedBehavior: capObserved,
    });
    setCapIssueText(res.issueText);
  };

  const generateBrokenLinkIssue = async () => {
    const res = await api.beta.reportBrokenLinkIssue({
      modelId: linkModelId,
      url: linkUrl,
      error: linkError,
    });
    setLinkIssueText(res.issueText);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Issue text copied to clipboard.');
    } catch {
      setStatus('Copy failed.');
    }
  };

  return (
    <div
      data-testid="feedback-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Feedback & Issue Reporter"
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
    >
      <div className="w-full max-w-xl rounded-xl border border-border bg-surface p-5 shadow-raised">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-title">Feedback &amp; Issue Reporter</h2>
          <div className="flex items-center gap-3">
            <a
              data-testid="public-roadmap-link"
              href={roadmapUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-primary hover:underline"
            >
              Public Roadmap ↗
            </a>
            <Button variant="ghost" data-testid="feedback-close" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5 border-b border-border pb-2">
          <Button
            variant={tab === 'feedback' ? 'primary' : 'ghost'}
            data-testid="feedback-tab-general"
            onClick={() => setTab('feedback')}
          >
            Send Feedback
          </Button>
          <Button
            variant={tab === 'capability' ? 'primary' : 'ghost'}
            data-testid="feedback-tab-capability"
            onClick={() => setTab('capability')}
          >
            Report Capability Mismatch
          </Button>
          <Button
            variant={tab === 'broken-link' ? 'primary' : 'ghost'}
            data-testid="feedback-tab-broken-link"
            onClick={() => setTab('broken-link')}
          >
            Report Broken Link
          </Button>
        </div>

        {tab === 'feedback' && (
          <div className="mt-3 space-y-3 text-xs">
            <textarea
              data-testid="feedback-message"
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe what happened, what you expected, or what we should improve..."
              className="w-full rounded-lg border border-border bg-background p-2.5 text-sm text-text"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-text-muted">
                <input
                  type="checkbox"
                  data-testid="feedback-include-diagnostics"
                  checked={includeDiagnostics}
                  onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                />
                Attach diagnostics zip (API keys &amp; tokens removed)
              </label>
              <Button variant="default" data-testid="feedback-capture-screenshot" onClick={() => void captureScreenshot()}>
                {screenshotDataUrl ? 'Re-capture screenshot' : 'Attach screenshot'}
              </Button>
            </div>
            {screenshotDataUrl && (
              <div className="rounded border border-border p-2">
                <img src={screenshotDataUrl} alt="Attached screenshot" className="max-h-28 rounded object-contain" />
              </div>
            )}
            <div className="flex justify-end">
              <Button
                variant="primary"
                data-testid="feedback-submit"
                disabled={!message.trim()}
                onClick={() => void submitFeedback()}
              >
                Create Feedback Bundle
              </Button>
            </div>
          </div>
        )}

        {tab === 'capability' && (
          <div className="mt-3 space-y-2.5 text-xs">
            <input
              data-testid="cap-model-id"
              value={capModelId}
              onChange={(e) => setCapModelId(e.target.value)}
              placeholder="Model ID (e.g. flux-klein-4b or veo-3)"
              className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-text"
            />
            <input
              data-testid="cap-expected"
              value={capExpected}
              onChange={(e) => setCapExpected(e.target.value)}
              placeholder="Expected capability or hardware route"
              className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-text"
            />
            <textarea
              data-testid="cap-observed"
              rows={2}
              value={capObserved}
              onChange={(e) => setCapObserved(e.target.value)}
              placeholder="Observed behavior / mismatch details"
              className="w-full rounded-lg border border-border bg-background p-2 text-sm text-text"
            />
            <Button
              variant="primary"
              data-testid="cap-generate-btn"
              disabled={!capModelId.trim() || !capObserved.trim()}
              onClick={() => void generateCapabilityIssue()}
            >
              Generate Ready-to-Send Issue Text
            </Button>
            {capIssueText && (
              <div className="space-y-1.5">
                <pre
                  data-testid="capability-issue-output"
                  className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-border bg-background p-2 text-[11px]"
                >
                  {capIssueText}
                </pre>
                <Button variant="default" onClick={() => void copyText(capIssueText)}>
                  Copy issue text
                </Button>
              </div>
            )}
          </div>
        )}

        {tab === 'broken-link' && (
          <div className="mt-3 space-y-2.5 text-xs">
            <input
              data-testid="broken-link-model-id"
              value={linkModelId}
              onChange={(e) => setLinkModelId(e.target.value)}
              placeholder="Model or asset ID"
              className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-text"
            />
            <input
              data-testid="broken-link-url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="Broken URL (https://...)"
              className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-text"
            />
            <input
              data-testid="broken-link-error"
              value={linkError}
              onChange={(e) => setLinkError(e.target.value)}
              placeholder="Error or HTTP status (e.g. 404 Not Found)"
              className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-text"
            />
            <Button
              variant="primary"
              data-testid="broken-link-generate-btn"
              disabled={!linkUrl.trim()}
              onClick={() => void generateBrokenLinkIssue()}
            >
              Generate Ready-to-Send Issue Text
            </Button>
            {linkIssueText && (
              <div className="space-y-1.5">
                <pre
                  data-testid="broken-link-issue-output"
                  className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-border bg-background p-2 text-[11px]"
                >
                  {linkIssueText}
                </pre>
                <Button variant="default" onClick={() => void copyText(linkIssueText)}>
                  Copy issue text
                </Button>
              </div>
            )}
          </div>
        )}

        {status && (
          <p data-testid="feedback-status" className="mt-3 text-xs text-success">
            {status}
          </p>
        )}
      </div>
    </div>
  );
}
