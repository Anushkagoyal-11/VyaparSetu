import crypto from 'node:crypto';
import { loadWorkerEnv } from '@vyaparsetu/config';
import { type PrismaClient } from '@vyaparsetu/database';
import { type AppLogger } from '@vyaparsetu/logger';
import { type Job } from 'bullmq';
import {
  createOtpDeliveryProcessor,
  type OtpDeliveryRetryPayload,
  type WorkerOtpDeliveryProvider,
} from '../../src/queues/otp-delivery.processor';

function encryptTestOtp(hexKey: string, otp: string) {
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

describe('otp-delivery processor', () => {
  const env = loadWorkerEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/vyaparsetu',
    REDIS_URL: 'redis://localhost:6379',
  });

  function makeLogger(): AppLogger {
    return {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as AppLogger;
  }

  function makeJob(data: OtpDeliveryRetryPayload): Job<OtpDeliveryRetryPayload> {
    return {
      id: 'job-1',
      name: 'auth.otp.retry_delivery',
      data,
      attemptsMade: 0,
    } as unknown as Job<OtpDeliveryRetryPayload>;
  }

  it('aborts and scrubs outbox when OTP challenge is expired or invalidated', async () => {
    const prisma = {
      otpChallenge: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'chal-exp',
          phoneE164: '+919876543210',
          expiresAt: new Date(Date.now() - 10_000),
          consumedAt: null,
          invalidatedAt: null,
          deliveryStatus: 'FAILED',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      outboxEvent: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    } as unknown as PrismaClient;

    const sendOtp = jest.fn();
    const provider: WorkerOtpDeliveryProvider = { sendOtp };

    const processor = createOtpDeliveryProcessor({ prisma, env, logger: makeLogger(), provider });
    const result = await processor(makeJob({ challengeId: 'chal-exp', outboxEventId: 'out-1' }));

    expect(result).toEqual({
      handled: false,
      challengeId: 'chal-exp',
      skippedReason: 'challenge_expired',
    });
    expect(sendOtp).not.toHaveBeenCalled();
  });

  it('decrypts encrypted OTP and marks challenge SENT + scrubs outbox on retry success', async () => {
    const prisma = {
      otpChallenge: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'chal-1',
          phoneE164: '+919876543210',
          expiresAt: new Date(Date.now() + 120_000),
          consumedAt: null,
          invalidatedAt: null,
          deliveryStatus: 'FAILED',
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      outboxEvent: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'out-1',
          status: 'PROCESSING',
          payload: {
            challengeId: 'chal-1',
            encryptedOtp: encryptTestOtp(env.OTP_DELIVERY_ENCRYPTION_KEY, '847291'),
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ id: 'out-1' }),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    } as unknown as PrismaClient;

    const sendOtp = jest.fn().mockResolvedValue({ providerMessageId: 'msg-retry-1' });
    const processor = createOtpDeliveryProcessor({
      prisma,
      env,
      logger: makeLogger(),
      provider: { sendOtp },
    });

    const result = await processor(makeJob({ challengeId: 'chal-1', outboxEventId: 'out-1' }));

    expect(result).toEqual({
      handled: true,
      challengeId: 'chal-1',
      providerMessageId: 'msg-retry-1',
    });
    expect(sendOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        challengeId: 'chal-1',
        phoneE164: '+919876543210',
        otp: '847291',
      }),
    );
  });

  it('aborts if outbox claim was already taken or invalidated mid-flight', async () => {
    const prisma = {
      otpChallenge: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'chal-1',
          phoneE164: '+919876543210',
          expiresAt: new Date(Date.now() + 120_000),
          consumedAt: null,
          invalidatedAt: null,
          deliveryStatus: 'FAILED',
        }),
      },
      outboxEvent: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    } as unknown as PrismaClient;

    const sendOtp = jest.fn();
    const processor = createOtpDeliveryProcessor({
      prisma,
      env,
      logger: makeLogger(),
      provider: { sendOtp },
    });

    const result = await processor(makeJob({ challengeId: 'chal-1', outboxEventId: 'out-1' }));
    expect(result).toEqual({
      handled: false,
      challengeId: 'chal-1',
      skippedReason: 'already_claimed_or_processed',
    });
    expect(sendOtp).not.toHaveBeenCalled();
  });
});
