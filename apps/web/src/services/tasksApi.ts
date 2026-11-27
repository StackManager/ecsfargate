import { getRuntimeConfig } from '../config/runtimeConfig';
import {
  type ChaosScenario,
  type ClusterInfo,
  type ReadyStatus,
  type TaskItem,
} from '../types/api';
import { HttpClient } from './httpClient';

export interface TasksApiClient {
  getInfo(): Promise<ClusterInfo>;
  getReady(): Promise<ReadyStatus>;
  listTasks(): Promise<TaskItem[]>;
  createTask(title: string): Promise<TaskItem>;
  toggleTask(id: string): Promise<TaskItem>;
  deleteTask(id: string): Promise<void>;
  triggerChaos(scenario: ChaosScenario): Promise<unknown>;
}

export function createTasksApi(httpClient?: HttpClient): TasksApiClient {
  const client = httpClient ?? new HttpClient(getRuntimeConfig().apiBaseUrl);

  return {
    getInfo() {
      return client.request<ClusterInfo>('/api/info');
    },
    getReady() {
      return client.request<ReadyStatus>('/ready');
    },
    async listTasks() {
      const response = await client.request<{ items: TaskItem[] }>('/api/tasks');
      return response.items;
    },
    createTask(title: string) {
      return client.request<TaskItem>('/api/tasks', {
        method: 'POST',
        body: { title },
      });
    },
    toggleTask(id: string) {
      return client.request<TaskItem>(`/api/tasks/${id}/toggle`, {
        method: 'PATCH',
      });
    },
    async deleteTask(id: string) {
      await client.request<unknown>(`/api/tasks/${id}`, {
        method: 'DELETE',
      });
    },
    triggerChaos(scenario: ChaosScenario) {
      return client.request<unknown>(`/api/chaos/${scenario}`, {
        method: 'POST',
      });
    },
  };
}
