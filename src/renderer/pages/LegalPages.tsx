import { useState } from 'react';
import { Card, CardTitle } from '../components/Page';
import Button from '../components/Button';

type LegalTab = 'terms' | 'privacy';

/**
 * In-app Terms of Service and Privacy / Local-Data Policy placeholders.
 * Clearly marked for legal review prior to public release.
 */
export default function LegalPages() {
  const [tab, setTab] = useState<LegalTab>('privacy');

  return (
    <div data-testid="legal-pages-card">
      <Card>
      <div className="studio-section-header flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Terms &amp; Privacy</CardTitle>
        <div className="flex items-center gap-1.5">
          <Button
            variant={tab === 'privacy' ? 'primary' : 'ghost'}
            data-testid="legal-tab-privacy"
            onClick={() => setTab('privacy')}
          >
            Privacy &amp; Local Data
          </Button>
          <Button
            variant={tab === 'terms' ? 'primary' : 'ghost'}
            data-testid="legal-tab-terms"
            onClick={() => setTab('terms')}
          >
            Terms of Service
          </Button>
        </div>
      </div>

      <p className="mt-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-warning">
        Placeholder legal text — replace with counsel-approved copy after legal review.
      </p>

      {tab === 'privacy' ? (
        <div data-testid="legal-privacy-content" className="mt-3 space-y-2 text-xs leading-relaxed text-text-muted">
          <p className="font-semibold text-text">Local-First Privacy Policy (Placeholder)</p>
          <p>
            Lowend AI Video keeps all projects, scripts, consistency libraries, voice samples, rendered videos, and
            configuration files on your PC by default. We do not collect telemetry, analytics, or usage profiles.
          </p>
          <p>
            <strong className="text-text">What leaves your PC:</strong> Nothing leaves your PC unless you explicitly
            configure and invoke a third-party cloud provider (for example OpenAI, Google Gemini, ElevenLabs, Runway,
            Kling, or Hugging Face downloads). When you run a cloud generation or model download, only the prompt,
            selected reference assets, and API key for that provider are sent directly from your PC to that provider.
          </p>
          <p>
            <strong className="text-text">API Keys:</strong> Provider keys are stored locally using OS-level encryption
            (Electron safeStorage / Windows DPAPI) and are excluded from settings exports.
          </p>
        </div>
      ) : (
        <div data-testid="legal-terms-content" className="mt-3 space-y-2 text-xs leading-relaxed text-text-muted">
          <p className="font-semibold text-text">Terms of Service (Placeholder)</p>
          <p>
            By using Lowend AI Video, you confirm that you have the necessary rights and permissions for all scripts,
            transcripts, images, music, and voice samples you import or process.
          </p>
          <p>
            You agree not to clone any person&apos;s voice without their explicit, documented consent, and to comply with
            applicable platform disclosure rules (such as YouTube&apos;s synthetic/altered media disclosure) and third-party
            model or API provider terms of service.
          </p>
          <p>
            Software and bundled third-party tools are provided &ldquo;AS IS&rdquo; without warranty. See the
            Third-party licences table below and <code className="text-text">THIRD_PARTY_NOTICES.txt</code> for
            applicable open-source and model licences.
          </p>
        </div>
      )}
      </Card>
    </div>
  );
}
