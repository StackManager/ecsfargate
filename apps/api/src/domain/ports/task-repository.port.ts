import { type CreateTaskInput, type Task } from '../entities/task.entity';

export interface TaskRepository {
  list(): Promise<Task[]>;
  findById(id: string): Promise<Task | null>;
  create(input: CreateTaskInput): Promise<Task>;
  toggleDone(id: string): Promise<Task | null>;
  delete(id: string): Promise<boolean>;
}
