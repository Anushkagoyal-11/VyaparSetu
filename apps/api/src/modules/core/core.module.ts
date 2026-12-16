import { Global, Module } from '@nestjs/common';
import { type ApiEnv, loadApiEnv } from '@vyaparsetu/config';
import { type AppLogger, createLogger } from '@vyaparsetu/logger';

export const APP_ENV = Symbol('APP_ENV');
export const APP_LOGGER = Symbol('APP_LOGGER');

@Global()
@Module({
  providers: [
    {
      provide: APP_ENV,
      useFactory: (): ApiEnv => loadApiEnv(),
    },
    {
      provide: APP_LOGGER,
      inject: [APP_ENV],
      useFactory: (env: ApiEnv): AppLogger =>
        createLogger({
          service: 'vyaparsetu-api',
          level: env.LOG_LEVEL,
          pretty: env.LOG_PRETTY,
        }),
    },
  ],
  exports: [APP_ENV, APP_LOGGER],
})
export class CoreModule {}
