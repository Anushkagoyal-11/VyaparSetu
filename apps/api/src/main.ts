import 'reflect-metadata';
import { type INestApplication, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type ApiEnv, parseCorsOrigins } from '@vyaparsetu/config';
import { type AppLogger } from '@vyaparsetu/logger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { NestPinoLogger } from './common/nest-logger.service';
import { ResponseEnvelopeInterceptor } from './common/response-envelope.interceptor';
import { APP_ENV, APP_LOGGER } from './modules/core/core.module';

export function configureApp(app: INestApplication): { env: ApiEnv; logger: AppLogger } {
  const env = app.get<ApiEnv>(APP_ENV);
  const logger = app.get<AppLogger>(APP_LOGGER);

  app.useLogger(new NestPinoLogger(logger));
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: parseCorsOrigins(env.API_CORS_ORIGINS),
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Correlation-Id',
      'Idempotency-Key',
    ],
    exposedHeaders: ['X-Correlation-Id'],
  });
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
  app.useGlobalFilters(new AllExceptionsFilter(logger));
  app.enableShutdownHooks();

  return { env, logger };
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const { env, logger } = configureApp(app);

  await app.listen(env.API_PORT);
  logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'VyaparSetu API listening');
}

if (require.main === module) {
  void bootstrap();
}
