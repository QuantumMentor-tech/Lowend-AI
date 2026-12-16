// Runtime contracts for provider calls. Pure TypeScript: adapters receive an
// injected fetch + clock, so they are testable without network or Electron.
import type { Offering, ProviderConfig, ProviderKind } from '../../shared/providers';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMRequest {
  kind: 'llm';
  messages: LLMMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  /** Ask for a single JSON object as the answer. */
  json?: boolean;
}

export interface ImageReference {
  bytes: Uint8Array;
  mime: string;
}

export interface ImageRequest {
  kind: 'image';
  prompt: string;
  count?: number;
  aspect?: '16:9' | '9:16' | '1:1';
  /** Character/place sheets sent to models that support reference input. */
  references?: ImageReference[];
}

export interface VideoRequest {
  kind: 'video';
  prompt: string;
  seconds: number;
  aspect?: string;
  references?: ImageReference[];
  firstFrame?: ImageReference;
  lastFrame?: ImageReference;
}

export interface TTSRequest {
  kind: 'tts';
  text: string;
  voice?: string;
  /** 0.5 – 2.0 playback speed where the provider supports it. */
  speed?: number;
  format?: 'wav' | 'mp3';
}

export interface MusicRequest {
  kind: 'music';
  prompt: string;
  seconds: number;
}

export interface SFXRequest {
  kind: 'sfx';
  prompt: string;
  count?: number;
}

export interface StockRequest {
  kind: 'stock';
  query: string;
  count?: number;
}

export type ProviderRequest =
  LLMRequest | ImageRequest | VideoRequest | TTSRequest | MusicRequest | SFXRequest | StockRequest;

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  units?: number;
  unit?: string;
  raw?: unknown;
}

/** Structural subset of fetch so tests can pass a tiny fake. */
export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    redirect?: RequestRedirect;
  },
) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
  headers?: { get(name: string): string | null };
  /** Required only by binary endpoints (TTS). */
  arrayBuffer?(): Promise<ArrayBuffer>;
}>;

export interface ProviderCallContext {
  offering: Offering;
  provider: ProviderConfig;
  apiKey: string;
  signal: AbortSignal;
  fetch: FetchLike;
  now(): number;
  requestId: string;
  meta: { projectId?: string; action?: string };
}

export interface ProviderCallResult {
  text?: string;
  /** Extra asset fields (uri, mime, bytes, durationSec, meta). */
  asset?: {
    uri?: string;
    mime?: string;
    bytes?: number;
    durationSec?: number;
    meta?: Record<string, unknown>;
  };
  usage: Usage;
  /** Binary payload for TTS and other media calls. */
  audio?: { bytes: Uint8Array; mime: string };
  /** Binary payload for images and clips. */
  binary?: { bytes: Uint8Array; mime: string };
  raw?: unknown;
}

export interface ProviderAdapter {
  /** Catalog `api` value this adapter implements. */
  readonly api: string;
  readonly kind: ProviderKind;
  run(request: ProviderRequest, ctx: ProviderCallContext): Promise<ProviderCallResult>;
}
