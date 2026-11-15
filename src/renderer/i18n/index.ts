// Tiny i18n: flat JSON tables, {param} interpolation, no library.
// To add a language, copy en.json, translate it and register it in `tables`.
import { useEffect, useState } from 'react';
import en from './en.json';

type Table = Record<string, string>;

const tables: Record<string, Table> = { en };
const listeners = new Set<() => void>();
let current = 'en';

export function availableLanguages(): string[] {
  return Object.keys(tables);
}

export function setLocale(code: string): void {
  if (!tables[code] || code === current) return;
  current = code;
  for (const listener of listeners) listener();
}

export function getLocale(): string {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Re-renders the calling component when the locale changes. */
export function useLocale(): string {
  const [locale, setLocaleState] = useState(current);
  useEffect(() => subscribe(() => setLocaleState(current)), []);
  return locale;
}

/** Translate a key. Falls back to English, then to the key itself. Never throws. */
export function t(key: string, params?: Record<string, string | number>): string {
  const raw = tables[current]?.[key] ?? tables.en[key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

/** m:ss for a number of seconds. */
export function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
