import type { ProviderInfo } from '../../shared/types';

/** Providers shown on the API Keys page, with a link to their key page. */
export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    keyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.openai.com/api-keys',
    category: 'llm',
    hint: 'Chat, images and TTS. The key is sent only to api.openai.com.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    keyPlaceholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    category: 'llm',
    hint: 'Claude Messages API. Uses x-api-key, not a bearer token.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    keyPlaceholder: 'sk-or-v1-…',
    docsUrl: 'https://openrouter.ai/keys',
    category: 'llm',
    hint: 'One key for many text and image models.',
  },
  {
    id: 'gemini',
    label: 'Google AI (Gemini)',
    keyPlaceholder: 'AIza…',
    docsUrl: 'https://aistudio.google.com/api-keys',
    category: 'llm',
    hint: 'Gemini text and image generation through the Google AI API.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    keyPlaceholder: 'sk-…',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    category: 'llm',
    hint: 'OpenAI-compatible chat at api.deepseek.com.',
  },
  {
    id: 'moonshot',
    label: 'Moonshot (Kimi)',
    keyPlaceholder: 'sk-…',
    docsUrl: 'https://platform.moonshot.ai/console/api-keys',
    category: 'llm',
    hint: 'Kimi chat through the OpenAI-compatible Moonshot API.',
  },
  {
    id: 'qwen',
    label: 'Qwen (DashScope)',
    keyPlaceholder: 'sk-…',
    docsUrl: 'https://bailian.console.alibabacloud.com/',
    category: 'llm',
    hint: 'Qwen through the DashScope OpenAI-compatible endpoint.',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    keyPlaceholder: 'xai-…',
    docsUrl: 'https://console.x.ai/',
    category: 'llm',
    hint: 'Grok chat through the OpenAI-compatible xAI API.',
  },
  {
    id: 'zhipu',
    label: 'Zhipu (GLM)',
    keyPlaceholder: '…',
    docsUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    category: 'llm',
    hint: 'GLM through the OpenAI-compatible Zhipu API.',
  },
  {
    id: 'fal',
    label: 'fal.ai',
    keyPlaceholder: 'fal API key',
    docsUrl: 'https://fal.ai/dashboard/keys',
    category: 'image',
    hint: 'Image and video models; Kling and Veo can be routed through fal.',
  },
  {
    id: 'higgsfield',
    label: 'Higgsfield',
    keyPlaceholder: 'key_id:key_secret',
    docsUrl: 'https://console.higgsfield.ai',
    category: 'image',
    hint: 'Image and video generation. Join the key id and secret with a colon.',
  },
  {
    id: 'byteplus',
    label: 'BytePlus ModelArk',
    keyPlaceholder: 'API key',
    docsUrl: 'https://console.byteplus.com/ark',
    category: 'video',
    hint: 'Seedream images and Seedance video. Verify the current ModelArk endpoint in the console.',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs',
    keyPlaceholder: 'sk_…',
    docsUrl: 'https://elevenlabs.io/app/settings/api-keys',
    category: 'audio',
    hint: 'Voice, narration and sound effects.',
  },
  {
    id: 'pixabay',
    label: 'Pixabay (free stock)',
    keyPlaceholder: 'paste API key',
    docsUrl: 'https://pixabay.com/api/docs/',
    category: 'stock',
    hint: 'Free stock photos. No model list endpoint.',
  },
  {
    id: 'pexels',
    label: 'Pexels (free stock)',
    keyPlaceholder: 'paste API key',
    docsUrl: 'https://www.pexels.com/api/new/',
    category: 'stock',
    hint: 'Free stock photos. No model list endpoint.',
  },
  {
    id: 'replicate',
    label: 'Replicate',
    keyPlaceholder: 'r8_...',
    docsUrl: 'https://replicate.com/account/api-tokens',
    category: 'video',
    hint: 'Hosted models, including video. Model listing needs an account-specific endpoint.',
  },
];

export const ACCOUNT_PROVIDERS = ['openrouter', 'gemini', 'higgsfield', 'fal', 'elevenlabs'] as const;

export function getProvider(id: string): ProviderInfo | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
