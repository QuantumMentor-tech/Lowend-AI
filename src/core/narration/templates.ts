import type { VoiceRef } from '../../shared/providers';

export interface NarrationTemplate {
  id: string;
  /** i18n key suffix: narration.template.<id>.label / .hint */
  voice: VoiceRef;
}

/**
 * One-click voice + speed presets. They point at the free Edge voices so a new
 * project can render without any API key; change the voice afterwards and the
 * template id simply becomes "custom".
 */
export const NARRATION_TEMPLATES: NarrationTemplate[] = [
  { id: 'bedtime', voice: { provider: 'edge', voice: 'en-US-AriaNeural', speed: 0.85 } },
  { id: 'documentary', voice: { provider: 'edge', voice: 'en-US-GuyNeural', speed: 0.95 } },
  { id: 'shorts', voice: { provider: 'edge', voice: 'en-US-JennyNeural', speed: 1.15 } },
];

export function getTemplate(id: string | null): NarrationTemplate | undefined {
  return NARRATION_TEMPLATES.find((template) => template.id === id);
}
