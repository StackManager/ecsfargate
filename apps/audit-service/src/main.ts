import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createStructuredLogger } from '@osecs/observability';
import { AppModule } from './app.module';
import { loadAuditEnv } from './config/env';
import { createDbPool, waitForDatabaseAndMigrate } from './infrastructure/db/pool';

async function bootstrap(): Promise<void> {
  const config = loadAuditEnv(process.env);
  const logger = createStructuredLogger({
    service: 'audit-service',
    env: config.appEnv,
    level: config.logLevel,
  });

  const pool = createDbPool(config);
  await waitForDatabaseAndMigrate(pool, logger);

  const app = await NestFactory.create(AppModule.register({ config, logger, pool }), {
    logger: false,
  });
  app.enableShutdownHooks();

  await app.listen(config.port, '0.0.0.0');
  logger.info(
    { operation: 'app.bootstrap', port: config.port, env: config.appEnv },
    'audit-service listening',
  );
}

void bootstrap();
