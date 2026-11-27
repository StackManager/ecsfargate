import { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../services/httpClient';
import { type TasksApiClient } from '../services/tasksApi';
import { type ApiErrorDetail, type ClusterInfo, type ReadyStatus } from '../types/api';

export interface UseClusterStatusResult {
  info: ClusterInfo | null;
  ready: ReadyStatus | null;
  seenHostnames: string[];
  loading: boolean;
  error: ApiErrorDetail | null;
  refresh: () => Promise<void>;
  probeBalancing: (attempts?: number) => Promise<void>;
}

export function useClusterStatus(api: TasksApiClient): UseClusterStatusResult {
  const [info, setInfo] = useState<ClusterInfo | null>(null);
  const [ready, setReady] = useState<ReadyStatus | null>(null);
  const [seenHostnames, setSeenHostnames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorDetail | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [infoRes, readyRes] = await Promise.all([api.getInfo(), api.getReady()]);
      setInfo(infoRes);
      setReady(readyRes);
      setSeenHostnames((prev) =>
        prev.includes(infoRes.hostname) ? prev : [...prev, infoRes.hostname],
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.detail);
      } else {
        setError({
          errorCode: 'UNKNOWN_ERROR',
          message: 'Error consultando el estado del clúster',
          statusCode: 0,
          correlationId: 'n/a',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [api]);

  const probeBalancing = useCallback(
    async (attempts = 5) => {
      setLoading(true);
      setError(null);
      try {
        const results = await Promise.all(Array.from({ length: attempts }, () => api.getInfo()));
        const latest = results[results.length - 1];
        if (latest) {
          setInfo(latest);
        }
        setSeenHostnames((prev) => {
          const next = new Set(prev);
          for (const item of results) {
            next.add(item.hostname);
          }
          return Array.from(next);
        });
      } catch (err) {
        if (err instanceof ApiClientError) {
          setError(err.detail);
        }
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { info, ready, seenHostnames, loading, error, refresh, probeBalancing };
}
