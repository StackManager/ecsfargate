import { useState, type FormEvent } from 'react';

interface TaskFormProps {
  onCreateTask: (title: string) => Promise<boolean>;
}

export function TaskForm({ onCreateTask }: TaskFormProps) {
  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      return;
    }
    setSubmitting(true);
    try {
      const ok = await onCreateTask(trimmed);
      if (ok) {
        setTitle('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="task-form" onSubmit={(e) => void handleSubmit(e)}>
      <input
        type="text"
        aria-label="Nueva tarea"
        placeholder="Ej. Verificar logs en CloudWatch Logs Insights..."
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={160}
      />
      <button type="submit" disabled={submitting || title.trim().length === 0}>
        {submitting ? 'Guardando...' : 'Crear Tarea'}
      </button>
    </form>
  );
}
