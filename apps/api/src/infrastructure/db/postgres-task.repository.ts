import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Pool } from 'pg';
import { type CreateTaskInput, type Task } from '../../domain/entities/task.entity';
import { type TaskRepository } from '../../domain/ports/task-repository.port';
import { API_DB_POOL } from '../../domain/ports/tokens';

interface TaskRow {
  id: string;
  title: string;
  completed: boolean;
  created_at: Date | string;
}

function mapRow(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    completed: row.completed,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

@Injectable()
export class PostgresTaskRepository implements TaskRepository {
  public constructor(@Inject(API_DB_POOL) private readonly pool: Pool) {}

  public async list(): Promise<Task[]> {
    const result = await this.pool.query<TaskRow>(
      `SELECT id, title, completed, created_at FROM tasks ORDER BY created_at DESC`,
    );
    return result.rows.map(mapRow);
  }

  public async findById(id: string): Promise<Task | null> {
    const result = await this.pool.query<TaskRow>(
      `SELECT id, title, completed, created_at FROM tasks WHERE id = $1`,
      [id],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  }

  public async create(input: CreateTaskInput): Promise<Task> {
    const id = randomUUID();
    const result = await this.pool.query<TaskRow>(
      `INSERT INTO tasks (id, title) VALUES ($1, $2) RETURNING id, title, completed, created_at`,
      [id, input.title],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to insert task');
    }
    return mapRow(row);
  }

  public async toggleDone(id: string): Promise<Task | null> {
    const result = await this.pool.query<TaskRow>(
      `UPDATE tasks SET completed = NOT completed WHERE id = $1 RETURNING id, title, completed, created_at`,
      [id],
    );
    const row = result.rows[0];
    return row ? mapRow(row) : null;
  }

  public async delete(id: string): Promise<boolean> {
    const result = await this.pool.query(`DELETE FROM tasks WHERE id = $1`, [id]);
    return (result.rowCount ?? 0) > 0;
  }
}
