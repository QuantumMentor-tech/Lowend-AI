export interface UsageCounters {
  optIn: boolean;
  buildsStarted: number;
  buildsFinished: number;
  failuresByCategory: Record<string, number>;
  lastUpdatedAt: number | null;
}

export interface UsageEventInput {
  event: 'build_started' | 'build_finished' | 'build_failed';
  category?: string;
}

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  highlights: string[];
}

export interface CapabilityMismatchInput {
  modelId: string;
  expectedCapability: string;
  observedBehavior: string;
  hardwareSummary?: string;
  appVersion?: string;
}

export interface BrokenLinkInput {
  modelId: string;
  url: string;
  statusCode?: number;
  error?: string;
  appVersion?: string;
}

export interface FeedbackSubmitInput {
  message: string;
  includeDiagnostics: boolean;
  screenshotDataUrl?: string | null;
}

export interface FeedbackSubmitResult {
  ok: boolean;
  bundlePath?: string;
  diagnosticsZipPath?: string;
  error?: string;
}

export interface BetaApi {
  submitFeedback(input: FeedbackSubmitInput): Promise<FeedbackSubmitResult>;
  captureScreenshot(): Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
  usageSnapshot(): Promise<UsageCounters>;
  recordUsageEvent(input: UsageEventInput): Promise<UsageCounters>;
  resetUsage(): Promise<UsageCounters>;
  releaseNotes(): Promise<{ currentVersion: string; notes: ReleaseNoteEntry[]; roadmapUrl: string }>;
  reportCapabilityMismatch(input: CapabilityMismatchInput): Promise<{ ok: boolean; issueText: string }>;
  reportBrokenLinkIssue(input: BrokenLinkInput): Promise<{ ok: boolean; issueText: string }>;
  exportQuickStartPdf(): Promise<{ ok: boolean; path?: string; bytes?: number; error?: string }>;
}
