import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { type TasksApiClient } from '../src/services/tasksApi';
import { type TaskItem } from '../src/types/api';

describe('App', () => {
  it('renders cluster status and creates a task through TasksApiClient', async () => {
    const user = userEvent.setup();
    const tasks: TaskItem[] = [];

    const mockApi: TasksApiClient = {
      getInfo: vi.fn().mockResolvedValue({
        service: 'tasks-api',
        env: 'local',
        version: '0.1.0',
        hostname: 'api-container-1',
        uptimeSeconds: 10,
        faultInjectionEnabled: true,
      }),
      getReady: vi.fn().mockResolvedValue({
        status: 'ready',
        service: 'tasks-api',
        dbLatencyMs: 2,
      }),
      listTasks: vi.fn().mockImplementation(async () => [...tasks]),
      createTask: vi.fn().mockImplementation(async (title: string) => {
        const created: TaskItem = {
          id: 't-1',
          title,
          completed: false,
          createdAt: new Date().toISOString(),
        };
        tasks.unshift(created);
        return created;
      }),
      toggleTask: vi.fn(),
      deleteTask: vi.fn(),
      triggerChaos: vi.fn(),
    };

    render(<App apiClient={mockApi} />);

    await waitFor(() => {
      expect(screen.getAllByText('api-container-1').length).toBeGreaterThan(0);
    });

    await user.type(screen.getByLabelText('Nueva tarea'), 'Probar ECS local');
    await user.click(screen.getByRole('button', { name: 'Crear Tarea' }));

    await waitFor(() => {
      expect(screen.getByText('Probar ECS local')).toBeInTheDocument();
    });
  });
});
