import { useEffect, useState } from 'react';
import type { JobsSnapshot } from '../../shared/types';
import { getApi } from '../lib/bridge';

const EMPTY: JobsSnapshot['worker'] = { running: false, ready: false, restarts: 0, lastHeartbeatAt: null };

/** Polls the worker health shown in the sidebar footer. */
export function useWorkerStatus(): JobsSnapshot['worker'] {
  const [worker, setWorker] = useState(EMPTY);

  useEffect(() => {
    const api = getApi();
    let mounted = true;
    const load = async () => {
      try {
        const snapshot = await api.jobs.list();
        if (mounted) setWorker(snapshot.worker);
      } catch {
        /* keep the previous value */
      }
    };
    void load();
    const timer = setInterval(() => void load(), 2500);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  return worker;
}
