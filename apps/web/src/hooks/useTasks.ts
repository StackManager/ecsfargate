import { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../services/httpClient';
import { type TasksApiClient } from '../services/tasksApi';
import { type ApiErrorDetail, type ChaosScenario, type TaskItem } from '../types/api';

export interface UseTasksResult {
  tasks: TaskItem[];
  loading: boolean;
  error: ApiErrorDetail | null;
  createTask: (title: string) => Promise<boolean>;
  toggleTask: (id: string) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  triggerChaos: (scenario: ChaosScenario) => Promise<void>;
  clearError: () => void;
}

function toErrorDetail(err: unknown): ApiErrorDetail {
  if (err instanceof ApiClientError) {
    return err.detail;
  }
  return {
    errorCode: 'UNKNOWN_ERROR',
    message: err instanceof Error ? err.message : 'Error inesperado',
    statusCode: 0,
    correlationId: 'n/a',
  };
}

export function useTasks(api: TasksApiClient): UseTasksResult {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiErrorDetail | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await api.listTasks();
      setTasks(items);
      setError(null);
    } catch (err) {
      setError(toErrorDetail(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const createTask = useCallback(
    async (title: string): Promise<boolean> => {
      setError(null);
      try {
        const created = await api.createTask(title);
        setTasks((prev) => [created, ...prev]);
        return true;
      } catch (err) {
        setError(toErrorDetail(err));
        return false;
      }
    },
    [api],
  );

  const toggleTask = useCallback(
    async (id: string) => {
      setError(null);
      try {
        const updated = await api.toggleTask(id);
        setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
      } catch (err) {
        setError(toErrorDetail(err));
      }
    },
    [api],
  );

  const deleteTask = useCallback(
    async (id: string) => {
      setError(null);
      try {
        await api.deleteTask(id);
        setTasks((prev) => prev.filter((t) => t.id !== id));
      } catch (err) {
        setError(toErrorDetail(err));
      }
    },
    [api],
  );

  const triggerChaos = useCallback(
    async (scenario: ChaosScenario) => {
      setError(null);
      try {
        await api.triggerChaos(scenario);
      } catch (err) {
        setError(toErrorDetail(err));
      }
    },
    [api],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    tasks,
    loading,
    error,
    createTask,
    toggleTask,
    deleteTask,
    triggerChaos,
    clearError,
  };
}
