import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import { type AppLogger } from '@vyaparsetu/logger';
import { type DependencyCheck } from '@vyaparsetu/shared-types';
import Redis from 'ioredis';
import { APP_ENV, APP_LOGGER } from '../core/core.module';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  public readonly client: Redis;

  constructor(
    @Inject(APP_ENV) env: ApiEnv,
    @Inject(APP_LOGGER) private readonly logger: AppLogger,
  ) {
    this.client = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2000,
    });

    this.client.on('error', (err: Error) => {
      this.logger.warn({ err: err.message }, 'Redis client error');
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.client.connect();
      this.logger.info('Redis connection established');
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'Initial Redis connection failed; readiness probe will report down until reachable',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit().catch(() => {
      this.client.disconnect();
    });
  }

  async checkHealth(): Promise<DependencyCheck> {
    const startedAt = Date.now();
    try {
      if (this.client.status === 'wait') {
        await this.client.connect();
      }
      const pong = await this.client.ping();
      return {
        status: pong === 'PONG' ? 'up' : 'down',
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : 'Redis ping failed',
      };
    }
  }
}
