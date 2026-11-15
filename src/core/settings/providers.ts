import type { ProviderInfo } from '../../shared/types';

/** Providers shown on the API Keys page, with a link to their key page. */
export const PROVIDERS: readonly ProviderInfo[] = [
  { id: 'openrouter', label: 'OpenRouter', keyPlaceholder: 'sk-or-v1-...', docsUrl: 'https://openrouter.ai/keys' },
  {
    id: 'gemini',
    label: 'Google Gemini',
    keyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/api-keys',
  },
  { id: 'openai', label: 'OpenAI', keyPlaceholder: 'sk-...', docsUrl: 'https://platform.openai.com/api-keys' },
  {
    id: 'anthropic',
    label: 'Anthropic',
    keyPlaceholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs',
    keyPlaceholder: 'sk_...',
    docsUrl: 'https://elevenlabs.io/app/settings/api-keys',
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
    id: 'fal',
    label: 'fal.ai (images)',
    keyPlaceholder: 'key_id:key_secret',
    docsUrl: 'https://fal.ai/dashboard/keys',
    hint: 'Paid per image.',
  },
  {
    id: 'replicate',
    label: 'Replicate',
    keyPlaceholder: 'r8_...',
    docsUrl: 'https://replicate.com/account/api-tokens',
  },
];

export function getProvider(id: string): ProviderInfo | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
