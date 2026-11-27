import { randomUUID } from 'node:crypto';
import { type CreateTaskInput, type Task } from '../../domain/entities/task.entity';
import { type TaskRepository } from '../../domain/ports/task-repository.port';

export class InMemoryTaskRepository implements TaskRepository {
  private readonly tasks: Task[] = [];

  public async list(): Promise<Task[]> {
    return [...this.tasks];
  }

  public async findById(id: string): Promise<Task | null> {
    return this.tasks.find((task) => task.id === id) ?? null;
  }

  public async create(input: CreateTaskInput): Promise<Task> {
    const task: Task = {
      id: randomUUID(),
      title: input.title,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    this.tasks.unshift(task);
    return task;
  }

  public async toggleDone(id: string): Promise<Task | null> {
    const index = this.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return null;
    }
    const existing = this.tasks[index];
    if (!existing) {
      return null;
    }
    const updated: Task = { ...existing, completed: !existing.completed };
    this.tasks[index] = updated;
    return updated;
  }

  public async delete(id: string): Promise<boolean> {
    const index = this.tasks.findIndex((task) => task.id === id);
    if (index === -1) {
      return false;
    }
    this.tasks.splice(index, 1);
    return true;
  }
}
