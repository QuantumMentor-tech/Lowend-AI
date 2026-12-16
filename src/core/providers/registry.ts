import { geminiAdapter, geminiInteractionsAdapter } from './llm/gemini';
import { openRouterAdapter } from './llm/openrouter';
import { openAiChatAdapter } from './llm/openai-chat';
import { anthropicAdapter } from './llm/anthropic';
import { openAiImagesAdapter } from './image/openai';
import { geminiImageAdapter } from './image/gemini';
import { falVideoAdapter } from './video/fal';
import { geminiOmniVideoAdapter, geminiVideoAdapter } from './video/gemini';
import { geminiMusicAdapter, elevenLabsSfxAdapter } from './tts/generated-audio';
import {
  edgeAdapter,
  elevenLabsTtsAdapter,
  geminiTtsAdapter,
  geminiInteractionsTtsAdapter,
  kokoroAdapter,
  openAiTtsAdapter,
  type SpeechSynth,
} from './tts/adapters';
import { pexelsAdapter, pixabayAdapter } from './stock/stock';
import { falImageAdapter, openRouterImageAdapter } from './image/images';
import { comfyImageAdapter, comfyMusicAdapter, comfyVideoAdapter } from './comfy/adapters';
import { ollamaAdapter } from './llm/ollama';
import type { ProviderAdapter } from './types';

/** Adapters that need no injected runtime. */
export const ADAPTERS: Record<string, ProviderAdapter> = {
  [openRouterAdapter.api]: openRouterAdapter,
  [geminiAdapter.api]: geminiAdapter,
  [geminiInteractionsAdapter.api]: geminiInteractionsAdapter,
  [openAiChatAdapter.api]: openAiChatAdapter,
  [anthropicAdapter.api]: anthropicAdapter,
  [openAiImagesAdapter.api]: openAiImagesAdapter,
  [geminiImageAdapter.api]: geminiImageAdapter,
  [falVideoAdapter.api]: falVideoAdapter,
  [geminiVideoAdapter.api]: geminiVideoAdapter,
  [geminiOmniVideoAdapter.api]: geminiOmniVideoAdapter,
  [geminiMusicAdapter.api]: geminiMusicAdapter,
  [elevenLabsSfxAdapter.api]: elevenLabsSfxAdapter,
  [openAiTtsAdapter.api]: openAiTtsAdapter,
  [elevenLabsTtsAdapter.api]: elevenLabsTtsAdapter,
  [geminiTtsAdapter.api]: geminiTtsAdapter,
  [geminiInteractionsTtsAdapter.api]: geminiInteractionsTtsAdapter,
  [pixabayAdapter.api]: pixabayAdapter,
  [pexelsAdapter.api]: pexelsAdapter,
  [openRouterImageAdapter.api]: openRouterImageAdapter,
  [falImageAdapter.api]: falImageAdapter,
  [comfyImageAdapter.api]: comfyImageAdapter,
  [comfyVideoAdapter.api]: comfyVideoAdapter,
  [comfyMusicAdapter.api]: comfyMusicAdapter,
  [ollamaAdapter.api]: ollamaAdapter,
};

export interface SynthOptions {
  /** Edge Read Aloud engine (free, online). */
  edge?: SpeechSynth;
  /** Local Kokoro ONNX engine (free, offline). */
  kokoro?: SpeechSynth;
}

/** Static adapters plus whichever free/local engines the host could construct. */
export function buildAdapters(synths: SynthOptions = {}): Record<string, ProviderAdapter> {
  const adapters: Record<string, ProviderAdapter> = { ...ADAPTERS };
  if (synths.edge) adapters['edge-tts'] = edgeAdapter(synths.edge);
  if (synths.kokoro) adapters['kokoro-local'] = kokoroAdapter(synths.kokoro);
  return adapters;
}

export function getAdapter(api: string): ProviderAdapter | undefined {
  return ADAPTERS[api];
}
