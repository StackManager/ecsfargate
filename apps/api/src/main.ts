import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import {
  CORRELATION_ID_HEADER,
  SIMULATE_ERROR_HEADER,
  createStructuredLogger,
} from '@osecs/observability';
import { AppModule } from './app.module';
import { loadApiEnv } from './config/env';
import { createDbPool, waitForDatabaseAndMigrate } from './infrastructure/db/pool';

async function bootstrap(): Promise<void> {
  const config = loadApiEnv(process.env);
  const logger = createStructuredLogger({
    service: 'tasks-api',
    env: config.appEnv,
    level: config.logLevel,
  });

  const pool = createDbPool(config);
  await waitForDatabaseAndMigrate(pool, logger);

  const app = await NestFactory.create(AppModule.register({ config, logger, pool }), {
    logger: false,
  });

  const allowedOrigins = config.corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', CORRELATION_ID_HEADER, SIMULATE_ERROR_HEADER],
    exposedHeaders: [CORRELATION_ID_HEADER],
  });
  app.enableShutdownHooks();

  await app.listen(config.port, '0.0.0.0');
  logger.info(
    { operation: 'app.bootstrap', port: config.port, env: config.appEnv },
    'tasks-api listening',
  );
}

void bootstrap();
