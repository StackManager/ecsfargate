export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
}

export interface ClusterInfo {
  service: string;
  env: string;
  version: string;
  hostname: string;
  uptimeSeconds: number;
  faultInjectionEnabled: boolean;
}

export interface ReadyStatus {
  status: string;
  service: string;
  dbLatencyMs: number;
}

export type ChaosScenario = 'api-error' | 'audit-error' | 'audit-timeout' | 'db-failure';

export interface ApiErrorDetail {
  errorCode: string;
  message: string;
  statusCode: number;
  correlationId: string;
  service?: string;
}
