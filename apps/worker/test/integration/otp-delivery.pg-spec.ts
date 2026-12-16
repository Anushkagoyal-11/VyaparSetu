import crypto from 'node:crypto';
import { loadWorkerEnv } from '@vyaparsetu/config';
import { createPrismaClient, type PrismaClient } from '@vyaparsetu/database';
import { createLogger } from '@vyaparsetu/logger';
import { type Job } from 'bullmq';
import {
  createOtpDeliveryProcessor,
  type OtpDeliveryRetryPayload,
} from '../../src/queues/otp-delivery.processor';

function encryptOtp(hexKey: string, otp: string) {
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  return {
    alg: 'aes-256-gcm' as const,
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    ct: encrypted.toString('hex'),
  };
}

describe('Worker OTP Delivery Outbox Integration (Real PostgreSQL)', () => {
  const databaseUrl =
    process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@localhost:5432/vyaparsetu';
  const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  const env = loadWorkerEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
  });
  const logger = createLogger({ service: 'vyaparsetu-worker-pg-test', level: 'silent' });
  let prisma: PrismaClient;

  const testPhones = ['+919900000201', '+919900000202'];

  async function cleanup() {
    await prisma.otpChallenge.deleteMany({
      where: { phoneE164: { in: testPhones } },
    });
    await prisma.outboxEvent.deleteMany({
      where: { aggregateType: 'OtpChallenge' },
    });
  }

  beforeAll(async () => {
    prisma = createPrismaClient({ datasourceUrl: env.DATABASE_URL });
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    await cleanup();
  });

  afterEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    if (prisma) {
      await cleanup();
      await prisma.$disconnect();
    }
  });

  it('retries failed OTP delivery from encrypted PostgreSQL outbox, marks SENT, and scrubs payload', async () => {
    const expiresAt = new Date(Date.now() + 300_000);
    const challenge = await prisma.otpChallenge.create({
      data: {
        phoneE164: '+919900000201',
        purpose: 'LOGIN_OR_REGISTER',
        otpHash: 'dummy-hash',
        otpSalt: 'dummy-salt',
        deliveryStatus: 'FAILED',
        deliveryAttempts: 1,
        lastDeliveryError: 'Initial gateway timeout',
        expiresAt,
      },
    });
    const outbox = await prisma.outboxEvent.create({
      data: {
        aggregateType: 'OtpChallenge',
        aggregateId: challenge.id,
        eventType: 'auth.otp.delivery_requested',
        status: 'PENDING',
        attempts: 1,
        payload: {
          challengeId: challenge.id,
          encryptedOtp: encryptOtp(env.OTP_DELIVERY_ENCRYPTION_KEY, '731942'),
        },
      },
    });

    const sendOtp = jest.fn().mockResolvedValue({ providerMessageId: 'worker-retry-ok-1' });
    const processor = createOtpDeliveryProcessor({
      prisma,
      env,
      logger,
      provider: { sendOtp },
    });

    const res = await processor({
      id: 'job-retry-ok',
      name: 'auth.otp.retry_delivery',
      attemptsMade: 1,
      data: { challengeId: challenge.id, outboxEventId: outbox.id },
    } as unknown as Job<OtpDeliveryRetryPayload>);

    expect(res).toEqual({
      handled: true,
      challengeId: challenge.id,
      providerMessageId: 'worker-retry-ok-1',
    });
    expect(sendOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        challengeId: challenge.id,
        phoneE164: '+919900000201',
        otp: '731942',
      }),
    );

    const updatedChallenge = await prisma.otpChallenge.findUnique({ where: { id: challenge.id } });
    expect(updatedChallenge?.deliveryStatus).toBe('SENT');
    expect(updatedChallenge?.deliveryAttempts).toBe(2);
    expect(updatedChallenge?.providerMessageId).toBe('worker-retry-ok-1');
    expect(updatedChallenge?.lastDeliveryError).toBeNull();

    const updatedOutbox = await prisma.outboxEvent.findUnique({ where: { id: outbox.id } });
    expect(updatedOutbox?.status).toBe('PROCESSED');
    expect(JSON.stringify(updatedOutbox?.payload)).not.toContain('731942');
  });

  it('aborts retry and scrubs outbox when challenge was invalidated in PostgreSQL', async () => {
    const challenge = await prisma.otpChallenge.create({
      data: {
        phoneE164: '+919900000202',
        purpose: 'LOGIN_OR_REGISTER',
        otpHash: 'dummy-hash',
        otpSalt: 'dummy-salt',
        deliveryStatus: 'FAILED',
        deliveryAttempts: 1,
        invalidatedAt: new Date(),
        expiresAt: new Date(Date.now() + 300_000),
      },
    });
    const outbox = await prisma.outboxEvent.create({
      data: {
        aggregateType: 'OtpChallenge',
        aggregateId: challenge.id,
        eventType: 'auth.otp.delivery_requested',
        status: 'PENDING',
        attempts: 1,
        payload: {
          challengeId: challenge.id,
          encryptedOtp: encryptOtp(env.OTP_DELIVERY_ENCRYPTION_KEY, '555666'),
        },
      },
    });

    const sendOtp = jest.fn();
    const processor = createOtpDeliveryProcessor({
      prisma,
      env,
      logger,
      provider: { sendOtp },
    });

    const res = await processor({
      id: 'job-retry-stale',
      name: 'auth.otp.retry_delivery',
      attemptsMade: 1,
      data: { challengeId: challenge.id, outboxEventId: outbox.id },
    } as unknown as Job<OtpDeliveryRetryPayload>);

    expect(res).toEqual({
      handled: false,
      challengeId: challenge.id,
      skippedReason: 'challenge_invalidated',
    });
    expect(sendOtp).not.toHaveBeenCalled();

    const updatedChallenge = await prisma.otpChallenge.findUnique({ where: { id: challenge.id } });
    expect(updatedChallenge?.deliveryStatus).toBe('SKIPPED');
    const updatedOutbox = await prisma.outboxEvent.findUnique({ where: { id: outbox.id } });
    expect(updatedOutbox?.status).toBe('FAILED');
    expect(JSON.stringify(updatedOutbox?.payload)).not.toContain('555666');
  });
});
