import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JobEvent, JobInfo, JobsSnapshot } from '../../shared/types';
import { getApi } from '../lib/bridge';

const EMPTY_SNAPSHOT: JobsSnapshot = {
  jobs: [],
  worker: { running: false, ready: false, restarts: 0, lastHeartbeatAt: null },
};

export interface JobsController {
  jobs: JobInfo[];
  worker: JobsSnapshot['worker'];
  lastEvent: JobEvent | null;
  refresh(): Promise<void>;
  start(kind: string, params?: Record<string, unknown>): Promise<string | null>;
  pause(jobId: string): Promise<void>;
  resume(jobId: string): Promise<void>;
  cancel(jobId: string): Promise<void>;
}

function mergeJob(jobs: JobInfo[], job: JobInfo): JobInfo[] {
  const index = jobs.findIndex((j) => j.id === job.id);
  const next = index === -1 ? [job, ...jobs] : jobs.map((j) => (j.id === job.id ? job : j));
  return next.sort((a, b) => b.createdAt - a.createdAt);
}

export function useJobs(): JobsController {
  const api = useMemo(() => getApi(), []);
  const [snapshot, setSnapshot] = useState<JobsSnapshot>(EMPTY_SNAPSHOT);
  const [lastEvent, setLastEvent] = useState<JobEvent | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await api.jobs.list();
      if (mounted.current) setSnapshot(next);
    } catch {
      /* the UI keeps the last known state */
    }
  }, [api]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const off = api.jobs.onEvent((event) => {
      setLastEvent(event);
      setSnapshot((prev) => ({ ...prev, jobs: mergeJob(prev.jobs, event.job) }));
    });
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      mounted.current = false;
      off();
      clearInterval(timer);
    };
  }, [api, refresh]);

  const start = useCallback(
    async (kind: string, params?: Record<string, unknown>) => {
      try {
        const result = await api.jobs.start({ kind, params });
        await refresh();
        return result.jobId;
      } catch {
        return null;
      }
    },
    [api, refresh],
  );

  const pause = useCallback(
    async (jobId: string) => {
      await api.jobs.pause(jobId);
      await refresh();
    },
    [api, refresh],
  );

  const resume = useCallback(
    async (jobId: string) => {
      await api.jobs.resume(jobId);
      await refresh();
    },
    [api, refresh],
  );

  const cancel = useCallback(
    async (jobId: string) => {
      await api.jobs.cancel(jobId);
      await refresh();
    },
    [api, refresh],
  );

  return { jobs: snapshot.jobs, worker: snapshot.worker, lastEvent, refresh, start, pause, resume, cancel };
}
