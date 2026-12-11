export type NoticeCategory = 'library' | 'model' | 'bundled_asset';

export interface NoticeEntry {
  category: NoticeCategory;
  name: string;
  version?: string;
  license: string;
  source: string;
}

export interface AttributionItem {
  kind: 'stock' | 'music' | 'sfx';
  title: string;
  creator: string;
  provider: string;
  license: string;
  url?: string;
}

export interface ComplianceNoticesPayload {
  entries: NoticeEntry[];
  text: string;
}

export interface ExportAttributionInput {
  items: AttributionItem[];
  outPath?: string;
}

export interface ExportAttributionResult {
  path: string;
  bytes: number;
  text: string;
}

export const YOUTUBE_AI_DISCLOSURE_TEXT =
  'AI Disclosure: This video contains altered or synthetic media (AI-generated visuals, voice narration, and/or audio) produced with Lowend AI Video.';

export interface ComplianceApi {
  notices(): Promise<ComplianceNoticesPayload>;
  exportAttribution(input: ExportAttributionInput): Promise<ExportAttributionResult>;
}
