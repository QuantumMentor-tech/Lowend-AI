export const PAGES = [
  'new-video',
  'projects',
  'seasons',
  'cast',
  'consistency',
  'camera',
  'novels',
  'screening',
  'voice',
  'models',
  'accounts',
  'ledger',
  'pro',
  'batch',
  'setup',
  'settings',
  'how-to-use',
] as const;

export type PageId = (typeof PAGES)[number];

export function isPageId(value: unknown): value is PageId {
  return typeof value === 'string' && (PAGES as readonly string[]).includes(value);
}
