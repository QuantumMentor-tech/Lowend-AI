// Catalog + provider types shared by main, preload and the renderer.
// Everything that describes "which model at what price" lives in the editable
// resources/catalog.json; these types only describe the shape.

export type ProviderKind = 'llm' | 'image' | 'video' | 'tts' | 'music' | 'sfx' | 'stock';
export const ROUTED_TASKS = ['llm', 'image', 'video', 'tts', 'music', 'sfx'] as const;
export type ModelRouting = Partial<Record<(typeof ROUTED_TASKS)[number], string>>;

export type PriceUnit = 'llm_tokens' | 'image' | 'video_second' | 'audio_second' | 'tts_1k_chars' | 'request' | 'clip';

export interface Pricing {
  unit: PriceUnit;
  /** USD per 1,000 input tokens (llm_tokens only). */
  inputPer1k?: number;
  /** USD per 1,000 output tokens (llm_tokens only). */
  outputPer1k?: number;
  /** USD per one unit of the price unit (images, seconds, 1k chars, requests, clips). */
  perUnit?: number;
  /** Never quote less than this for a call. */
  minimum?: number;
  currency?: string;
}

export interface ProviderCapabilities {
  kind: ProviderKind;
  contextTokens?: number;
  maxOutputTokens?: number;
  json?: boolean;
  streaming?: boolean;
  /** Accepts reference images (identity/place sheets) as input. */
  reference?: boolean;
  videoReferenceImages?: number;
  videoFrameInterpolation?: boolean;
  maxSeconds?: number;
  maxCharacters?: number;
  formats?: string[];
}

export type AuthStyle = 'bearer' | 'x-goog-api-key' | 'xi-api-key';

/** A selectable voice for a TTS provider (catalog-driven, editable). */
export interface VoiceInfo {
  id: string;
  label: string;
  locale?: string;
  gender?: 'female' | 'male' | 'neutral';
  /** Free-form hints used by the "suggest three voices" matcher. */
  tags?: string[];
  /** Mentioned in the Voice Studio as a good fit for this kind of content. */
  bestFor?: string;
}

export interface ProviderVoicesInfo {
  provider: string;
  label: string;
  providerKind: ProviderKind;
  requiresKey: boolean;
  configured: boolean;
  voices: VoiceInfo[];
}

/** One wire protocol, e.g. OpenRouter's Responses API. */
export interface ProviderConfig {
  label: string;
  baseUrl: string;
  /** Protocol adapter id, e.g. "openrouter-responses". */
  api: string;
  auth: AuthStyle;
  docs?: string;
  /** Path appended to baseUrl for GET model lists; absent means no list API. */
  modelsPath?: string;
  timeoutMs?: number;
  enabled: boolean;
  /** Free engines (Edge, local Kokoro) need no key. Defaults to true. */
  requiresKey?: boolean;
  voices?: VoiceInfo[];
}

export interface Offering {
  timeoutMs?: number;
  id: string;
  kind: ProviderKind;
  provider: string;
  /** Overrides the provider's default adapter id for this offering. */
  api?: string;
  /** Optional endpoint path appended to the provider base URL (catalog-editable). */
  endpoint?: string;
  model: string;
  label: string;
  enabled: boolean;
  pricing: Pricing;
  capabilities: ProviderCapabilities;
  source?: string;
  notes?: string;
}

export interface Catalog {
  version: number;
  currency: string;
  updatedAt: string;
  providers: Record<string, ProviderConfig>;
  offerings: Offering[];
}

export type ModelDetectionSource = 'endpoint' | 'catalog' | 'unsupported';

export interface ModelDetection {
  ok: boolean;
  provider: string;
  source: ModelDetectionSource;
  models: string[];
  blocked: string[];
  offerings?: Offering[];
  fetchedAt: number;
  message: string;
  code?: 'no-list-endpoint' | 'auth' | 'rate_limit' | 'timeout' | 'network' | 'server' | 'unsupported';
}

export interface VideoModelLimits {
  maxSeconds?: number;
  minSeconds?: number;
  aspects?: string[];
  maxResolution?: string;
  resolutions?: string[];
  audio?: boolean;
  imageToVideo?: boolean;
  maxTotalRefs?: number;
  maxRefsByType?: Partial<Record<'character' | 'place' | 'building' | 'object' | 'tool' | 'style', number>>;
  supportedFrameModes?: (2 | 3)[];
  supportsMultiKeyframe?: boolean;
  supportsReferenceWithStartEndFrame?: boolean;
  supportsVoiceRef?: boolean;
  supportsLastFrameChaining?: boolean;
  tagSyntax?: 'bracket_image' | 'at_image' | 'at_element' | 'inline_name';
}

export interface VideoModelCapability {
  id: string;
  provider: string;
  label: string;
  verifiedOn: string | null;
  sources: string[];
  status: 'verified' | 'deprecated' | 'unverified';
  limits: VideoModelLimits;
  notes?: string;
}

export interface VideoCapabilityRegistry {
  version: number;
  updatedAt: string;
  models: VideoModelCapability[];
}

export interface CostEstimate {
  amount: number;
  /** Low end shown before a paid call (the single-attempt estimate). */
  low?: number;
  /** High end including retries/failover attempts. */
  high?: number;
  currency: string;
  breakdown: { label: string; amount: number }[];
  note?: string;
}

export interface CallCost {
  estimated: number;
  actual: number;
  currency: string;
}

export interface LedgerEntry {
  id: string;
  projectId: string | null;
  action: string;
  kind: ProviderKind;
  provider: string;
  model: string;
  estimated: number;
  actual: number;
  currency: string;
  units: number | null;
  unit: string | null;
  status: 'ok' | 'failed';
  errorCode: string | null;
  createdAt: number;
}

export interface LedgerTotals {
  calls: number;
  estimated: number;
  actual: number;
  currency: string;
}

export interface LedgerSnapshot {
  rows: LedgerEntry[];
  totals: LedgerTotals;
}

/** What a provider call produced, as the UI sees it. */
export interface AssetInfo {
  id: string;
  kind: ProviderKind;
  provider: string;
  model: string;
  text?: string;
  uri?: string;
  mime?: string;
  bytes?: number;
  durationSec?: number;
  createdAt: number;
  /** Licence, source URL, dimensions and anything else the UI must show. */
  meta?: Record<string, unknown>;
}

export interface CallInfo {
  offeringId: string;
  provider: string;
  model: string;
  attempts: number;
  durationMs: number;
  cost: CallCost;
}

export type AiAction =
  'script-writer' | 'hook-doctor' | 'improve-script' | 'auto-director' | 'rhyme-writer' | 'explainer-writer';

export interface ScriptWriterInput {
  projectId: string;
  topic: string;
  minutes: number;
  tone: string;
  facts: 'facts' | 'fiction';
  storyConstraint?: string;
  presetId?: string;
  mode?: string;
}

export type ScriptWriterBrief = Pick<ScriptWriterInput, 'topic' | 'minutes' | 'tone' | 'facts' | 'storyConstraint'>;

export interface HookDoctorInput {
  projectId: string;
  script: string;
}

export interface ImproveScriptInput {
  projectId: string;
  script: string;
  instructions?: string;
}

export interface HookSuggestion {
  text: string;
  why: string;
}

export interface HookReport {
  score: number;
  verdict: string;
  issues: string[];
  hooks: HookSuggestion[];
}

export interface DiagnosticInfo {
  line: number;
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  detail?: string;
}

export interface WriteScriptResult {
  script: string;
  diagnostics: DiagnosticInfo[];
  repaired: boolean;
  repairNote: string | null;
  call: CallInfo;
}

export interface HookDoctorResult {
  report: HookReport;
  call: CallInfo;
}

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

export interface ImproveScriptResult {
  script: string;
  diff: DiffLine[];
  diagnostics: DiagnosticInfo[];
  call: CallInfo;
}

export interface AiEstimate {
  action: AiAction;
  offeringId: string | null;
  provider: string | null;
  model: string | null;
  estimate: CostEstimate;
  available: boolean;
  reason?: string;
}

export interface CatalogView {
  catalog: Catalog;
  /** Provider ids that currently have a key stored. */
  configuredProviders: string[];
  /** Provider ids enabled in settings. */
  enabledProviders: string[];
  modelRouting?: Record<string, { options: Offering[]; automatic: string | null; selected: string | null }>;
}

/* ------------------------------------------------------------ narration */

export interface VoiceRef {
  provider: string;
  voice: string;
  /** 0.5 – 2.0, 1 = normal. */
  speed: number;
}

export interface NarrationSettings {
  mode: 'one' | 'per-character';
  storyteller: VoiceRef;
  /** Used when a provider or voice fails mid-render. */
  fallback: VoiceRef | null;
  /** Character name (as written in [CAST]) → voice. */
  characters: Record<string, { provider: string; voice: string; speed?: number }>;
  templateId: string | null;
}

export interface VoiceSuggestion {
  provider: string;
  voice: string;
  label: string;
  score: number;
  reason: string;
}

export interface AuditionResult {
  ok: boolean;
  provider: string;
  voice: string;
  mime: string;
  /** base64 audio for immediate playback in the renderer. */
  dataBase64: string;
  durationSec: number;
  error?: string;
}

export interface NarrationSegment {
  role: string;
  text: string;
  provider: string;
  voice: string;
  path: string;
  durationSec: number;
  fallbackUsed: boolean;
}

export interface SceneAudioInfo {
  projectId: string;
  sceneIdx: number;
  /** One concatenated file when every segment could be joined; otherwise null. */
  scenePath: string | null;
  durationSec: number;
  segments: NarrationSegment[];
  voiceMode: NarrationSettings['mode'];
  updatedAt: number;
}

export interface NarrationSceneInput {
  idx: number;
  chapter: string;
  narration: string;
  dialogue: { speaker: string; text: string }[];
}

export interface NarrationRenderInput {
  projectId: string;
  scenes: NarrationSceneInput[];
  settings: NarrationSettings;
}

export interface CaptionInfo {
  projectId: string;
  srtPath: string;
  cueCount: number;
  wordCount: number;
  updatedAt: number;
}
