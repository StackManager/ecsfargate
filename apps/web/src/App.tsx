import { useMemo } from 'react';
import { ChaosLabCard } from './components/ChaosLabCard';
import { ClusterStatusCard } from './components/ClusterStatusCard';
import { TaskForm } from './components/TaskForm';
import { TaskList } from './components/TaskList';
import { useClusterStatus } from './hooks/useClusterStatus';
import { useTasks } from './hooks/useTasks';
import { createTasksApi, type TasksApiClient } from './services/tasksApi';

interface AppProps {
  apiClient?: TasksApiClient;
}

export function App({ apiClient }: AppProps) {
  const api = useMemo(() => apiClient ?? createTasksApi(), [apiClient]);
  const cluster = useClusterStatus(api);
  const tasksState = useTasks(api);

  return (
    <main className="container">
      <header className="page-header">
        <h1>OsEcs — ECS Fargate &amp; Microservices Lab</h1>
        <p className="muted">
          React + NestJS (<code>tasks-api</code> &rarr; <code>audit-service</code>) + PostgreSQL +
          CloudWatch <code>awslogs</code>
        </p>
      </header>

      <ClusterStatusCard
        info={cluster.info}
        ready={cluster.ready}
        seenHostnames={cluster.seenHostnames}
        loading={cluster.loading}
        error={cluster.error}
        onRefresh={() => void cluster.refresh()}
        onProbeBalancing={() => void cluster.probeBalancing(5)}
      />

      <section className="card" aria-label="Tasks Manager">
        <h2>Tasks Manager</h2>
        <TaskForm onCreateTask={tasksState.createTask} />
        <TaskList
          tasks={tasksState.tasks}
          loading={tasksState.loading}
          onToggleTask={tasksState.toggleTask}
          onDeleteTask={tasksState.deleteTask}
        />
      </section>

      <ChaosLabCard
        enabled={cluster.info?.faultInjectionEnabled ?? false}
        lastError={tasksState.error}
        onTriggerScenario={tasksState.triggerChaos}
        onClearError={tasksState.clearError}
      />
    </main>
  );
}
