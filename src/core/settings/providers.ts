import type { ProviderInfo } from '../../shared/types';

/** Providers shown on the API Keys page, with a link to their key page. */
export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    keyPlaceholder: 'sk-or-v1-…',
    docsUrl: 'https://openrouter.ai/keys',
    hint: 'One key for many text and image models. Format: sk-or-v1- followed by the key body.',
  },
  {
    id: 'gemini',
    label: 'Google AI',
    keyPlaceholder: 'AIza…',
    docsUrl: 'https://aistudio.google.com/api-keys',
    hint: 'Gemini text, images and TTS. Google AI Studio keys normally start with AIza.',
  },
  {
    id: 'higgsfield',
    label: 'Higgsfield',
    keyPlaceholder: 'key_id:key_secret',
    docsUrl: 'https://console.higgsfield.ai',
    hint: 'Image and video generation. The credential is the key id and secret joined with a colon.',
  },
  {
    id: 'fal',
    label: 'fal.ai',
    keyPlaceholder: 'fal API key',
    docsUrl: 'https://fal.ai/dashboard/keys',
    hint: 'Image, video and audio models. Copy the single API key from the fal dashboard.',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs',
    keyPlaceholder: 'sk_…',
    docsUrl: 'https://elevenlabs.io/app/settings/api-keys',
    hint: 'Voice, narration and sound effects. ElevenLabs keys normally start with sk_.',
  },
  { id: 'openai', label: 'OpenAI', keyPlaceholder: 'sk-...', docsUrl: 'https://platform.openai.com/api-keys' },
  {
    id: 'anthropic',
    label: 'Anthropic',
    keyPlaceholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'pixabay',
    label: 'Pixabay (free stock)',
    keyPlaceholder: 'paste API key',
    docsUrl: 'https://pixabay.com/api/docs/',
    hint: 'Free. Create an account, then copy the API key from the docs page.',
  },
  {
    id: 'pexels',
    label: 'Pexels (free stock)',
    keyPlaceholder: 'paste API key',
    docsUrl: 'https://www.pexels.com/api/new/',
    hint: 'Free. Request a key on the Pexels API page.',
  },
  {
    id: 'replicate',
    label: 'Replicate',
    keyPlaceholder: 'r8_...',
    docsUrl: 'https://replicate.com/account/api-tokens',
  },
];

export const ACCOUNT_PROVIDERS = ['openrouter', 'gemini', 'higgsfield', 'fal', 'elevenlabs'] as const;

export function getProvider(id: string): ProviderInfo | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
