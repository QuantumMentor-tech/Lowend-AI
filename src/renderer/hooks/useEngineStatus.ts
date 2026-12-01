import { useEffect, useState } from 'react';
import type { EngineStatus } from '../../shared/types';
import { getApi } from '../lib/bridge';

/** Live engine list for the top-bar status pills. */
export function useEngineStatus(): EngineStatus[] {
  const [engines, setEngines] = useState<EngineStatus[]>([]);

  useEffect(() => {
    const api = getApi();
    let mounted = true;
    const load = async () => {
      try {
        const next = await api.processes.status();
        if (mounted) setEngines(next);
      } catch {
        /* keep the previous list */
      }
    };
    void load();
    const off = api.processes.onStatus((next) => {
      if (mounted) setEngines(next);
    });
    const timer = setInterval(() => void load(), 10_000);
    return () => {
      mounted = false;
      off();
      clearInterval(timer);
    };
  }, []);

  return engines;
}
