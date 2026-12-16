import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import { type AppLogger } from '@vyaparsetu/logger';
import { type DependencyCheck } from '@vyaparsetu/shared-types';
import { type ConnectionOptions, Queue } from 'bullmq';
import { APP_ENV, APP_LOGGER } from '../core/core.module';

export const SYSTEM_MAINTENANCE_QUEUE = 'system-maintenance';

export function buildRedisConnectionOptions(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const db =
    parsed.pathname && parsed.pathname !== '/' ? Number(parsed.pathname.slice(1)) : undefined;

  return {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(db !== undefined && !Number.isNaN(db) ? { db } : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    enableOfflineQueue: false,
    connectTimeout: 2000,
  };
}

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly maintenanceQueue: Queue;

  constructor(
    @Inject(APP_ENV) env: ApiEnv,
    @Inject(APP_LOGGER) private readonly logger: AppLogger,
  ) {
    this.maintenanceQueue = new Queue(SYSTEM_MAINTENANCE_QUEUE, {
      connection: buildRedisConnectionOptions(env.REDIS_URL),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });

    this.maintenanceQueue.on('error', (err: Error) => {
      this.logger.warn({ err: err.message }, 'BullMQ maintenance queue error');
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.maintenanceQueue.close().catch(() => undefined);
  }

  async enqueueHeartbeat(correlationId: string): Promise<string> {
    const job = await this.maintenanceQueue.add(
      'system.heartbeat',
      { correlationId, triggeredAt: new Date().toISOString() },
      { jobId: `heartbeat-${correlationId}` },
    );
    return job.id ?? correlationId;
  }

  async checkHealth(): Promise<DependencyCheck> {
    const startedAt = Date.now();
    try {
      await this.maintenanceQueue.getJobCounts('wait');
      return {
        status: 'up',
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : 'Queue connectivity check failed',
      };
    }
  }
}
