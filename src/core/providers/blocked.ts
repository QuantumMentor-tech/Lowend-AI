// Models that must never appear in a list or dropdown. Sora and the OpenAI
// Videos API are blocked product-wide, even if a provider returns them.
const BLOCKED = [
  /sora/i,
  new RegExp('^videos?(?:-|_|/|$)', 'i'),
  new RegExp('(^|/)openai/videos?(?:-|_|/|$)', 'i'),
];

export function isBlockedModelId(id: string): boolean {
  const value = String(id ?? '');
  return BLOCKED.some((pattern) => pattern.test(value));
}

export function filterBlockedModels(ids: readonly string[]): { models: string[]; blocked: string[] } {
  const models: string[] = [];
  const blocked: string[] = [];
  for (const id of ids) {
    if (isBlockedModelId(id)) blocked.push(id);
    else models.push(id);
  }
  return { models, blocked };
}

export const BLOCKED_MODEL_NOTE = 'Sora and the OpenAI Videos API are excluded from this app.';
