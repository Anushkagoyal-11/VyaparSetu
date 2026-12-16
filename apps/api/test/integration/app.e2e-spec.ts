import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { loadApiEnv } from '@vyaparsetu/config';
import { createLogger } from '@vyaparsetu/logger';
import {
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type HealthCheckResponse,
} from '@vyaparsetu/shared-types';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/main';
import { APP_ENV, APP_LOGGER } from '../../src/modules/core/core.module';
import { DatabaseService } from '../../src/modules/database/database.service';
import { QueueService } from '../../src/modules/queue/queue.service';
import { RedisService } from '../../src/modules/redis/redis.service';

type SupertestTarget = Parameters<typeof request>[0];

describe('API Health & Envelope HTTP Integration (mocked backing services)', () => {
  let app: INestApplication;
  let httpServer: SupertestTarget;
  const mockDb = { checkHealth: jest.fn() };
  const mockRedis = { checkHealth: jest.fn() };
  const mockQueue = { checkHealth: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_ENV)
      .useValue(
        loadApiEnv({
          NODE_ENV: 'test',
          LOG_LEVEL: 'silent',
          LOG_PRETTY: 'false',
          API_PORT: '4000',
          API_CORS_ORIGINS: 'http://localhost:3000',
          DATABASE_URL: 'postgresql://user:pass@localhost:5432/vyaparsetu',
          REDIS_URL: 'redis://localhost:6379',
          APP_VERSION: '0.1.0',
        }),
      )
      .overrideProvider(APP_LOGGER)
      .useValue(createLogger({ service: 'vyaparsetu-api-test', level: 'silent' }))
      .overrideProvider(DatabaseService)
      .useValue(mockDb)
      .overrideProvider(RedisService)
      .useValue(mockRedis)
      .overrideProvider(QueueService)
      .useValue(mockQueue)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    httpServer = app.getHttpServer() as SupertestTarget;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /api/v1/health/live returns 200 with envelope and correlation header', async () => {
    const res = await request(httpServer)
      .get('/api/v1/health/live')
      .set('x-correlation-id', 'corr-test-001')
      .expect(200);

    const body = res.body as ApiSuccessResponse<HealthCheckResponse>;
    expect(res.headers['x-correlation-id']).toBe('corr-test-001');
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('up');
    expect(body.meta.requestId).toBe('corr-test-001');
  });

  it('GET /api/v1/health/ready returns 200 when all dependencies are up', async () => {
    mockDb.checkHealth.mockResolvedValue({ status: 'up', latencyMs: 2 });
    mockRedis.checkHealth.mockResolvedValue({ status: 'up', latencyMs: 1 });
    mockQueue.checkHealth.mockResolvedValue({ status: 'up', latencyMs: 1 });

    const res = await request(httpServer).get('/api/v1/health/ready').expect(200);
    const body = res.body as ApiSuccessResponse<HealthCheckResponse>;
    expect(body.success).toBe(true);
    expect(body.data.dependencies.database?.status).toBe('up');
    expect(body.data.dependencies.redis?.status).toBe('up');
    expect(body.data.dependencies.queue?.status).toBe('up');
  });

  it('GET /api/v1/health/ready returns 503 with structured ApiErrorResponse when dependency is down', async () => {
    mockDb.checkHealth.mockResolvedValue({ status: 'down', latencyMs: 5, message: 'ECONNREFUSED' });
    mockRedis.checkHealth.mockResolvedValue({ status: 'up', latencyMs: 1 });
    mockQueue.checkHealth.mockResolvedValue({ status: 'up', latencyMs: 1 });

    const res = await request(httpServer).get('/api/v1/health/ready').expect(503);
    const body = res.body as ApiErrorResponse;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(body.error.details).toEqual(
      expect.arrayContaining([{ field: 'database', message: 'down: ECONNREFUSED' }]),
    );
  });

  it('returns structured NOT_FOUND envelope for unknown routes', async () => {
    const res = await request(httpServer).get('/api/v1/nonexistent').expect(404);
    const body = res.body as ApiErrorResponse;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('NOT_FOUND');
  });
});
