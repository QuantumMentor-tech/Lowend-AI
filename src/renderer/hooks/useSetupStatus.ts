import { useEffect, useState } from 'react';
import type { SetupSnapshot } from '../../shared/setup';
import { getApi } from '../lib/bridge';

/** Hardware/components summary for the top-bar setup pills. */
export function useSetupStatus(): SetupSnapshot | null {
  const [snapshot, setSnapshot] = useState<SetupSnapshot | null>(null);

  useEffect(() => {
    const api = getApi();
    let mounted = true;
    const load = async () => {
      try {
        const next = await api.setup.snapshot();
        if (mounted) setSnapshot(next);
      } catch {
        /* keep previous */
      }
    };
    void load();
    const offCatalog = api.models.onCatalogChanged(() => void load());
    const timer = setInterval(() => void load(), 15_000);
    return () => {
      mounted = false;
      offCatalog();
      clearInterval(timer);
    };
  }, []);

  return snapshot;
}
