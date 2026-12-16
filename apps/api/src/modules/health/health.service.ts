import { Inject, Injectable } from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import { type HealthCheckResponse } from '@vyaparsetu/shared-types';
import { APP_ENV } from '../core/core.module';
import { DatabaseService } from '../database/database.service';
import { QueueService } from '../queue/queue.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class HealthService {
  constructor(
    @Inject(APP_ENV) private readonly env: ApiEnv,
    private readonly databaseService: DatabaseService,
    private readonly redisService: RedisService,
    private readonly queueService: QueueService,
  ) {}

  getLiveness(): HealthCheckResponse {
    return {
      status: 'up',
      service: 'vyaparsetu-api',
      version: this.env.APP_VERSION,
      environment: this.env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies: {},
    };
  }

  async getReadiness(): Promise<HealthCheckResponse> {
    const [database, redis, queue] = await Promise.all([
      this.databaseService.checkHealth(),
      this.redisService.checkHealth(),
      this.queueService.checkHealth(),
    ]);

    const allUp = database.status === 'up' && redis.status === 'up' && queue.status === 'up';

    return {
      status: allUp ? 'up' : 'down',
      service: 'vyaparsetu-api',
      version: this.env.APP_VERSION,
      environment: this.env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      dependencies: {
        database,
        redis,
        queue,
      },
    };
  }
}
