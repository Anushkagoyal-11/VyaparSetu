import crypto from 'node:crypto';
import { type WorkerEnv } from '@vyaparsetu/config';
import { type PrismaClient } from '@vyaparsetu/database';
import { type AppLogger, runWithCorrelationContext } from '@vyaparsetu/logger';
import { type Job } from 'bullmq';

export const OTP_DELIVERY_QUEUE = 'otp-delivery';

export interface OtpDeliveryRetryPayload {
  challengeId: string;
  outboxEventId: string;
  correlationId?: string;
}

export interface EncryptedOtpEnvelope {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ct: string;
}

export interface WorkerOtpDeliveryProvider {
  sendOtp(payload: {
    phoneE164: string;
    otp: string;
    challengeId: string;
    expiresAt: Date;
  }): Promise<{ providerMessageId: string }>;
}

export interface OtpDeliveryJobResult {
  handled: boolean;
  challengeId: string;
  skippedReason?: string;
  providerMessageId?: string;
}

function maskPhone(phoneE164: string): string {
  if (phoneE164.length <= 4) {
    return '****';
  }
  return `${phoneE164.slice(0, 3)}****${phoneE164.slice(-4)}`;
}

function decryptOtpEnvelope(hexKey: string, envelope: EncryptedOtpEnvelope): string {
  const key = Buffer.from(hexKey, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ct, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function extractEncryptedEnvelope(payload: unknown): EncryptedOtpEnvelope | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const maybe = (payload as Record<string, unknown>)['encryptedOtp'];
  if (typeof maybe !== 'object' || maybe === null) {
    return null;
  }
  const env = maybe as Record<string, unknown>;
  if (
    env['alg'] === 'aes-256-gcm' &&
    typeof env['iv'] === 'string' &&
    typeof env['tag'] === 'string' &&
    typeof env['ct'] === 'string'
  ) {
    return {
      alg: 'aes-256-gcm',
      iv: env['iv'],
      tag: env['tag'],
      ct: env['ct'],
    };
  }
  return null;
}

export function createWorkerOtpProvider(
  env: WorkerEnv,
  logger: AppLogger,
): WorkerOtpDeliveryProvider {
  if (env.OTP_DELIVERY_PROVIDER === 'dev_console' && env.NODE_ENV !== 'production') {
    return {
      sendOtp(payload): Promise<{ providerMessageId: string }> {
        const providerMessageId = `dev-sim-retry-${crypto.randomUUID()}`;
        logger.info(
          {
            challengeId: payload.challengeId,
            maskedPhone: maskPhone(payload.phoneE164),
            providerMessageId,
            simulated: true,
          },
          'Simulated worker OTP retry dispatch (non-production stub; no SMS sent)',
        );
        return Promise.resolve({ providerMessageId });
      },
    };
  }

  return {
    sendOtp(): Promise<{ providerMessageId: string }> {
      return Promise.reject(
        new Error('No production SMS/WhatsApp OTP delivery provider is configured in worker'),
      );
    },
  };
}

export function createOtpDeliveryProcessor(deps: {
  prisma: PrismaClient;
  env: WorkerEnv;
  logger: AppLogger;
  provider?: WorkerOtpDeliveryProvider;
}) {
  const provider = deps.provider ?? createWorkerOtpProvider(deps.env, deps.logger);

  return (job: Job<OtpDeliveryRetryPayload>): Promise<OtpDeliveryJobResult> => {
    const correlationId = job.data?.correlationId ?? job.data?.challengeId ?? job.id ?? 'otp-job';

    return runWithCorrelationContext({ correlationId }, async () => {
      const { challengeId, outboxEventId } = job.data;
      const now = new Date();

      const challenge = await deps.prisma.otpChallenge.findUnique({
        where: { id: challengeId },
        select: {
          id: true,
          phoneE164: true,
          expiresAt: true,
          consumedAt: true,
          invalidatedAt: true,
          deliveryStatus: true,
        },
      });

      const scrubOutbox = async (status: 'PROCESSED' | 'FAILED', reason: string): Promise<void> => {
        await deps.prisma.outboxEvent.updateMany({
          where: { id: outboxEventId },
          data: {
            status,
            ...(status === 'PROCESSED' ? { processedAt: now } : { lastError: reason }),
            payload: { challengeId, scrubbed: true, reason },
          },
        });
      };

      if (!challenge) {
        await scrubOutbox('FAILED', 'challenge_not_found');
        return { handled: false, challengeId, skippedReason: 'challenge_not_found' };
      }

      if (challenge.deliveryStatus === 'SENT') {
        await scrubOutbox('PROCESSED', 'already_sent');
        return { handled: false, challengeId, skippedReason: 'already_sent' };
      }

      if (challenge.consumedAt !== null) {
        await scrubOutbox('PROCESSED', 'challenge_consumed');
        return { handled: false, challengeId, skippedReason: 'challenge_consumed' };
      }

      if (challenge.invalidatedAt !== null || challenge.expiresAt <= now) {
        const reason =
          challenge.invalidatedAt !== null ? 'challenge_invalidated' : 'challenge_expired';
        await deps.prisma.$transaction([
          deps.prisma.otpChallenge.updateMany({
            where: {
              id: challengeId,
              deliveryStatus: { in: ['PENDING', 'FAILED'] },
            },
            data: { deliveryStatus: 'SKIPPED' },
          }),
          deps.prisma.outboxEvent.updateMany({
            where: { id: outboxEventId },
            data: {
              status: 'FAILED',
              lastError: reason,
              payload: { challengeId, scrubbed: true, reason },
            },
          }),
        ]);
        deps.logger.info(
          { challengeId, reason, maskedPhone: maskPhone(challenge.phoneE164) },
          'Aborted stale OTP delivery retry',
        );
        return { handled: false, challengeId, skippedReason: reason };
      }

      const claim = await deps.prisma.outboxEvent.updateMany({
        where: {
          id: outboxEventId,
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: { status: 'PROCESSING' },
      });

      if (claim.count === 0) {
        return { handled: false, challengeId, skippedReason: 'already_claimed_or_processed' };
      }

      // Re-verify challenge state after acquiring the PROCESSING claim to avoid TOCTOU races
      // with concurrent verifyOtp or requestOtp supersession.
      const freshChallenge = await deps.prisma.otpChallenge.findUnique({
        where: { id: challengeId },
        select: {
          id: true,
          phoneE164: true,
          expiresAt: true,
          consumedAt: true,
          invalidatedAt: true,
          deliveryStatus: true,
        },
      });

      if (
        !freshChallenge ||
        freshChallenge.deliveryStatus === 'SENT' ||
        freshChallenge.consumedAt !== null ||
        freshChallenge.invalidatedAt !== null ||
        freshChallenge.expiresAt <= new Date()
      ) {
        const terminalStatus =
          freshChallenge &&
          (freshChallenge.deliveryStatus === 'SENT' || freshChallenge.consumedAt !== null)
            ? 'PROCESSED'
            : 'FAILED';
        await scrubOutbox(terminalStatus, 'invalidated_during_claim');
        return { handled: false, challengeId, skippedReason: 'invalidated_during_claim' };
      }

      const outbox = await deps.prisma.outboxEvent.findUnique({
        where: { id: outboxEventId },
        select: { id: true, status: true, payload: true },
      });

      const envelope = outbox ? extractEncryptedEnvelope(outbox.payload) : null;
      if (!outbox || !envelope) {
        await scrubOutbox('FAILED', 'missing_or_scrubbed_payload');
        return { handled: false, challengeId, skippedReason: 'missing_or_scrubbed_payload' };
      }

      const otp = decryptOtpEnvelope(deps.env.OTP_DELIVERY_ENCRYPTION_KEY, envelope);

      try {
        const result = await provider.sendOtp({
          phoneE164: freshChallenge.phoneE164,
          otp,
          challengeId: freshChallenge.id,
          expiresAt: freshChallenge.expiresAt,
        });

        await deps.prisma.$transaction([
          deps.prisma.otpChallenge.updateMany({
            where: {
              id: freshChallenge.id,
              consumedAt: null,
              invalidatedAt: null,
              deliveryStatus: { in: ['PENDING', 'FAILED'] },
            },
            data: {
              deliveryStatus: 'SENT',
              deliveryAttempts: { increment: 1 },
              providerMessageId: result.providerMessageId,
              sentAt: new Date(),
              lastDeliveryError: null,
            },
          }),
          deps.prisma.outboxEvent.update({
            where: { id: outbox.id },
            data: {
              status: 'PROCESSED',
              processedAt: new Date(),
              attempts: { increment: 1 },
              payload: {
                challengeId: freshChallenge.id,
                maskedPhone: maskPhone(freshChallenge.phoneE164),
                providerMessageId: result.providerMessageId,
                scrubbed: true,
              },
            },
          }),
        ]);

        return {
          handled: true,
          challengeId: freshChallenge.id,
          providerMessageId: result.providerMessageId,
        };
      } catch (error) {
        const errMessage =
          error instanceof Error ? error.message.slice(0, 500) : 'Worker delivery failed';
        await deps.prisma.$transaction([
          deps.prisma.otpChallenge.updateMany({
            where: {
              id: freshChallenge.id,
              consumedAt: null,
              invalidatedAt: null,
              deliveryStatus: { in: ['PENDING', 'FAILED'] },
            },
            data: {
              deliveryStatus: 'FAILED',
              deliveryAttempts: { increment: 1 },
              lastDeliveryError: errMessage,
            },
          }),
          deps.prisma.outboxEvent.update({
            where: { id: outbox.id },
            data: {
              status: 'FAILED',
              attempts: { increment: 1 },
              lastError: errMessage,
            },
          }),
        ]);
        throw error;
      }
    });
  };
}
