import { useCallback, useEffect, useState } from 'react';
import type { AppSettings, SettingsState } from '../../shared/types';
import { getApi } from '../lib/bridge';

export interface SettingsController {
  state: SettingsState | null;
  error: string | null;
  update(patch: Partial<AppSettings>): Promise<void>;
  chooseOutputDir(): Promise<boolean>;
  openOutputDir(): Promise<boolean>;
}

export function useSettings(): SettingsController {
  const api = getApi();
  const [state, setState] = useState<SettingsState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    api.settings
      .get()
      .then((next) => {
        if (mounted) setState(next);
      })
      .catch((err: unknown) => {
        if (mounted) setError(err instanceof Error ? err.message : 'settings unavailable');
      });
    const off = api.settings.onChange((next) => setState(next));
    return () => {
      mounted = false;
      off();
    };
  }, [api]);

  const update = useCallback(
    async (patch: Partial<AppSettings>) => {
      try {
        const next = await api.settings.update(patch);
        setState(next);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'settings save failed');
      }
    },
    [api],
  );

  const chooseOutputDir = useCallback(async () => {
    try {
      const result = await api.settings.chooseOutputDir();
      return !result.canceled;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'could not choose folder');
      return false;
    }
  }, [api]);

  const openOutputDir = useCallback(async () => {
    try {
      const result = await api.settings.openOutputDir();
      return result.ok;
    } catch {
      return false;
    }
  }, [api]);

  return { state, error, update, chooseOutputDir, openOutputDir };
}
