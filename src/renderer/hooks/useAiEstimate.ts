import { useEffect, useRef, useState } from 'react';
import type { AiAction, AiEstimate } from '../../shared/providers';
import { getApi } from '../lib/bridge';

/**
 * Prices the action two ways: locally is impossible (the catalog lives in main),
 * so ask the CostEstimator over IPC, debounced while the user types.
 */
export function useAiEstimate(action: AiAction, input: unknown, debounceMs = 350): AiEstimate | null {
  const [estimate, setEstimate] = useState<AiEstimate | null>(null);
  const payload = useRef(input);
  payload.current = input;
  const key = JSON.stringify(input ?? null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      getApi()
        .ai.estimate(action, payload.current)
        .then((next) => {
          if (!cancelled) setEstimate(next);
        })
        .catch(() => {
          if (!cancelled) setEstimate(null);
        });
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [action, key, debounceMs]);

  return estimate;
}
