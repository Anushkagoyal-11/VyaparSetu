import { loadWorkerEnv } from '@vyaparsetu/config';
import { createPrismaClient } from '@vyaparsetu/database';
import { createLogger } from '@vyaparsetu/logger';
import { type ConnectionOptions, Worker } from 'bullmq';
import Redis from 'ioredis';
import { startWorkerHealthServer } from './health-server';
import {
  createMaintenanceProcessor,
  SYSTEM_MAINTENANCE_QUEUE,
} from './queues/maintenance.processor';
import { createOtpDeliveryProcessor, OTP_DELIVERY_QUEUE } from './queues/otp-delivery.processor';

function buildConnectionOptions(redisUrl: string): ConnectionOptions {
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
  };
}

async function bootstrap(): Promise<void> {
  const env = loadWorkerEnv();
  const logger = createLogger({
    service: 'vyaparsetu-worker',
    level: env.LOG_LEVEL,
    pretty: env.LOG_PRETTY,
  });

  const prisma = createPrismaClient({ datasourceUrl: env.DATABASE_URL });
  const redis = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
  });

  try {
    await prisma.$connect();
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'Initial PostgreSQL connection failed; worker readiness probe will report down until reachable',
    );
  }

  try {
    await redis.connect();
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'Initial Redis connection failed',
    );
  }

  const maintenanceWorker = new Worker(
    SYSTEM_MAINTENANCE_QUEUE,
    createMaintenanceProcessor(logger),
    {
      connection: buildConnectionOptions(env.REDIS_URL),
      concurrency: env.WORKER_CONCURRENCY,
    },
  );

  maintenanceWorker.on('completed', (job) => {
    logger.info({ jobId: job.id, jobName: job.name }, 'Maintenance job completed');
  });

  maintenanceWorker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, jobName: job?.name, err: err.message },
      'Maintenance job failed',
    );
  });

  const otpDeliveryWorker = new Worker(
    OTP_DELIVERY_QUEUE,
    createOtpDeliveryProcessor({ prisma, env, logger }),
    {
      connection: buildConnectionOptions(env.REDIS_URL),
      concurrency: env.WORKER_CONCURRENCY,
    },
  );

  otpDeliveryWorker.on('completed', (job) => {
    logger.info({ jobId: job.id, jobName: job.name }, 'OTP delivery job completed');
  });

  otpDeliveryWorker.on('failed', (job, err) => {
    logger.error(
      { jobId: job?.id, jobName: job?.name, err: err.message },
      'OTP delivery job failed',
    );
  });

  const healthServer = startWorkerHealthServer({ env, prisma, redis, logger });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down VyaparSetu worker');
    await Promise.all([maintenanceWorker.close(), otpDeliveryWorker.close()]);
    await new Promise<void>((resolve) => healthServer.close(() => resolve()));
    await redis.quit().catch(() => redis.disconnect());
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

if (require.main === module) {
  void bootstrap();
}
