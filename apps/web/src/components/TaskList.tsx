import { type TaskItem } from '../types/api';

interface TaskListProps {
  tasks: TaskItem[];
  loading: boolean;
  onToggleTask: (id: string) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
}

export function TaskList({ tasks, loading, onToggleTask, onDeleteTask }: TaskListProps) {
  if (loading) {
    return <p className="muted">Cargando tareas...</p>;
  }

  if (tasks.length === 0) {
    return (
      <p className="muted">
        Aún no hay tareas registradas. Crea una arriba para probar API + Audit + PostgreSQL.
      </p>
    );
  }

  return (
    <ul className="task-list">
      {tasks.map((task) => (
        <li key={task.id} className={task.completed ? 'task-item done' : 'task-item'}>
          <label className="task-label">
            <input
              type="checkbox"
              checked={task.completed}
              onChange={() => void onToggleTask(task.id)}
            />
            <span>{task.title}</span>
          </label>
          <button
            type="button"
            className="danger"
            aria-label={`Eliminar ${task.title}`}
            onClick={() => void onDeleteTask(task.id)}
          >
            Eliminar
          </button>
        </li>
      ))}
    </ul>
  );
}
