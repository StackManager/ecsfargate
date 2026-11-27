import { Inject, Injectable } from '@nestjs/common';
import { type Pool } from 'pg';
import { type ReadinessProbe } from '../../domain/ports/readiness-probe.port';
import { API_DB_POOL } from '../../domain/ports/tokens';

@Injectable()
export class PostgresReadinessProbe implements ReadinessProbe {
  public constructor(@Inject(API_DB_POOL) private readonly pool: Pool) {}

  public async ping(): Promise<number> {
    const start = Date.now();
    await this.pool.query('SELECT 1');
    return Date.now() - start;
  }
}
