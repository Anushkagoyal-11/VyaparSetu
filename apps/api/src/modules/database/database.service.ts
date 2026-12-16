import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import {
  checkDatabaseHealth,
  createPrismaClient,
  type DatabaseHealthResult,
  type PrismaClient,
} from '@vyaparsetu/database';
import { type AppLogger } from '@vyaparsetu/logger';
import { APP_ENV, APP_LOGGER } from '../core/core.module';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  public readonly client: PrismaClient;

  constructor(
    @Inject(APP_ENV) env: ApiEnv,
    @Inject(APP_LOGGER) private readonly logger: AppLogger,
  ) {
    this.client = createPrismaClient({
      datasourceUrl: env.DATABASE_URL,
      logQueries: env.LOG_LEVEL === 'debug' || env.LOG_LEVEL === 'trace',
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.client.$connect();
      this.logger.info('PostgreSQL connection established');
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'Initial PostgreSQL connection failed; readiness probe will report degraded until reachable',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }

  async checkHealth(): Promise<DatabaseHealthResult> {
    return checkDatabaseHealth(this.client);
  }
}
