import { useState } from 'react';
import { YOUTUBE_AI_DISCLOSURE_TEXT, type AttributionItem } from '../../shared/compliance';
import { getApi } from '../lib/bridge';
import Button from './Button';

export interface ExportDisclosureCardProps {
  attributionItems?: AttributionItem[];
}

/**
 * Reminds creators about platform AI-content disclosure rules (e.g. YouTube)
 * with one-click copyable text and stock/music attribution export.
 */
export default function ExportDisclosureCard({ attributionItems = [] }: ExportDisclosureCardProps) {
  const [copied, setCopied] = useState(false);
  const [exportNote, setExportNote] = useState<string | null>(null);

  const copyDisclosure = async () => {
    try {
      await navigator.clipboard.writeText(YOUTUBE_AI_DISCLOSURE_TEXT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setExportNote('Could not copy to clipboard.');
    }
  };

  const exportAttribution = async () => {
    const res = await getApi().compliance.exportAttribution({ items: attributionItems });
    setExportNote(`Exported attribution (${res.bytes} bytes) → ${res.path}`);
  };

  return (
    <div
      data-testid="export-disclosure-card"
      className="mt-3 rounded-lg border border-border/80 bg-surface-raised/50 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-text">YouTube AI-Content Disclosure &amp; Attribution</span>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="default" data-testid="copy-ai-disclosure" onClick={() => void copyDisclosure()}>
            {copied ? 'Copied!' : 'Copy YouTube disclosure'}
          </Button>
          <Button variant="default" data-testid="export-attribution-btn" onClick={() => void exportAttribution()}>
            Export attribution (.txt)
          </Button>
        </div>
      </div>
      <p className="mt-1.5 text-text-muted">
        If uploading to YouTube or social platforms, enable the &ldquo;Altered or synthetic content&rdquo; disclosure
        and include the text below in your description:
      </p>
      <pre
        data-testid="youtube-ai-disclosure"
        className="mt-1.5 whitespace-pre-wrap rounded border border-border/60 bg-surface p-2 text-[11px] text-text"
      >
        {YOUTUBE_AI_DISCLOSURE_TEXT}
      </pre>
      {exportNote && (
        <p data-testid="attribution-export-status" className="mt-1.5 text-[11px] text-success">
          {exportNote}
        </p>
      )}
    </div>
  );
}
