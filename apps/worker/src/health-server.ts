import http, { type Server } from 'node:http';
import { type WorkerEnv } from '@vyaparsetu/config';
import { checkDatabaseHealth, type PrismaClient } from '@vyaparsetu/database';
import { type AppLogger } from '@vyaparsetu/logger';
import { type DependencyCheck, type HealthCheckResponse } from '@vyaparsetu/shared-types';
import type Redis from 'ioredis';

async function checkRedisHealth(redis: Redis): Promise<DependencyCheck> {
  const startedAt = Date.now();
  try {
    const pong = await redis.ping();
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

export function startWorkerHealthServer(params: {
  env: WorkerEnv;
  prisma: PrismaClient;
  redis: Redis;
  logger: AppLogger;
}): Server {
  const { env, prisma, redis, logger } = params;

  const server = http.createServer((req, res) => {
    if (req.url === '/health/live') {
      const payload: HealthCheckResponse = {
        status: 'up',
        service: 'vyaparsetu-worker',
        version: env.APP_VERSION,
        environment: env.NODE_ENV,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
        dependencies: {},
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(payload));
      return;
    }

    if (req.url === '/health/ready') {
      void Promise.all([checkDatabaseHealth(prisma), checkRedisHealth(redis)]).then(
        ([database, redisStatus]) => {
          const allUp = database.status === 'up' && redisStatus.status === 'up';
          const payload: HealthCheckResponse = {
            status: allUp ? 'up' : 'down',
            service: 'vyaparsetu-worker',
            version: env.APP_VERSION,
            environment: env.NODE_ENV,
            uptimeSeconds: Math.floor(process.uptime()),
            timestamp: new Date().toISOString(),
            dependencies: { database, redis: redisStatus },
          };
          res.writeHead(allUp ? 200 : 503, { 'content-type': 'application/json' });
          res.end(JSON.stringify(payload));
        },
      );
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  server.listen(env.WORKER_HEALTH_PORT, () => {
    logger.info({ port: env.WORKER_HEALTH_PORT }, 'Worker health server listening');
  });

  return server;
}
