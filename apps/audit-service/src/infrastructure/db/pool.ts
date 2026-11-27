import { Pool } from 'pg';
import { type StructuredLogger } from '@osecs/observability';
import { type AuditEnvConfig } from '../../config/env';

export function createDbPool(config: AuditEnvConfig): Pool {
  return new Pool({
    host: config.dbHost,
    port: config.dbPort,
    database: config.dbName,
    user: config.dbUser,
    password: config.dbPassword,
    ssl: config.dbSsl ? { rejectUnauthorized: false } : false,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export async function waitForDatabaseAndMigrate(
  pool: Pool,
  logger: StructuredLogger,
  maxAttempts = 10,
): Promise<void> {
  let attempt = 0;
  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      await pool.query('SELECT 1');
      await pool.query(`
        CREATE TABLE IF NOT EXISTS audit_events (
          id UUID PRIMARY KEY,
          task_id TEXT NOT NULL,
          action TEXT NOT NULL,
          actor_service TEXT NOT NULL,
          correlation_id TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_audit_events_task_id
        ON audit_events (task_id, created_at DESC);
      `);
      logger.info({ operation: 'db.migrate', attempt }, 'Audit database ready and migrated');
      return;
    } catch (error) {
      const delayMs = Math.min(500 * 2 ** (attempt - 1), 5000);
      logger.warn(
        {
          operation: 'db.migrate',
          attempt,
          delayMs,
          errorCode: 'DB_INIT_RETRY',
          errMessage: error instanceof Error ? error.message : 'Unknown error',
        },
        'Database not ready yet, retrying',
      );
      if (attempt >= maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
