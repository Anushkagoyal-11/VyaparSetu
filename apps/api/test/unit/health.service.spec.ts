import { type ApiEnv, loadApiEnv } from '@vyaparsetu/config';
import { type DatabaseService } from '../../src/modules/database/database.service';
import { HealthService } from '../../src/modules/health/health.service';
import { type QueueService } from '../../src/modules/queue/queue.service';
import { type RedisService } from '../../src/modules/redis/redis.service';

describe('HealthService', () => {
  const mockEnv: ApiEnv = loadApiEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    LOG_PRETTY: 'false',
    API_PORT: '4000',
    API_CORS_ORIGINS: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/vyaparsetu',
    REDIS_URL: 'redis://localhost:6379',
    APP_VERSION: '0.1.0',
  });

  it('reports up when database, redis, and queue are healthy', async () => {
    const db = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 2 }),
    } as unknown as DatabaseService;
    const redis = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 1 }),
    } as unknown as RedisService;
    const queue = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 1 }),
    } as unknown as QueueService;

    const service = new HealthService(mockEnv, db, redis, queue);
    const result = await service.getReadiness();

    expect(result.status).toBe('up');
    expect(result.dependencies.database?.status).toBe('up');
    expect(result.dependencies.redis?.status).toBe('up');
    expect(result.dependencies.queue?.status).toBe('up');
  });

  it('reports down when any dependency fails', async () => {
    const db = {
      checkHealth: jest
        .fn()
        .mockResolvedValue({ status: 'down', latencyMs: 5, message: 'DB unreachable' }),
    } as unknown as DatabaseService;
    const redis = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 1 }),
    } as unknown as RedisService;
    const queue = {
      checkHealth: jest.fn().mockResolvedValue({ status: 'up', latencyMs: 1 }),
    } as unknown as QueueService;

    const service = new HealthService(mockEnv, db, redis, queue);
    const result = await service.getReadiness();

    expect(result.status).toBe('down');
    expect(result.dependencies.database?.status).toBe('down');
  });
});
