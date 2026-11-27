import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { type StructuredLogger } from '@osecs/observability';
import { type Pool } from 'pg';
import { API_DB_POOL, API_LOGGER } from '../../domain/ports/tokens';

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  public constructor(
    @Inject(API_DB_POOL) private readonly pool: Pool,
    @Inject(API_LOGGER) private readonly logger: StructuredLogger,
  ) {}

  public async onApplicationShutdown(signal?: string): Promise<void> {
    this.logger.info(
      { operation: 'db.shutdown', signal: signal ?? 'unknown' },
      'Closing PostgreSQL pool cleanly',
    );
    await this.pool.end();
  }
}
