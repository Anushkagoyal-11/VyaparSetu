import crypto from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import { Prisma, runInTransaction } from '@vyaparsetu/database';
import { type AppLogger, getCorrelationId } from '@vyaparsetu/logger';
import {
  type AuthMeResponse,
  type AuthUserDto,
  ErrorCode,
  type OtpRequestResponse,
  type OtpVerifyResponse,
  type PlatformRole,
} from '@vyaparsetu/shared-types';
import { AuditService } from '../audit/audit.service';
import { APP_ENV, APP_LOGGER } from '../core/core.module';
import { DatabaseService } from '../database/database.service';
import { QueueService } from '../queue/queue.service';
import { type RequestOtpDto, type VerifyOtpDto } from './auth.dto';
import { type AuthenticatedUserContext } from './auth.guards';
import {
  encryptOtpForOutbox,
  generateOtpCode,
  generateSalt,
  hashOtp,
  maskPhoneE164,
  verifyOtpHash,
} from './otp-crypto';
import { OTP_DELIVERY_PROVIDER, type OtpDeliveryProvider } from './otp-delivery.provider';
import { RateLimitService } from './rate-limit.service';
import { SessionTokensService } from './session-tokens.service';

export const AUTH_RATE_LIMITS = {
  otpRequestIp: { maxRequests: 20, windowSeconds: 900 },
  otpRequestPhone: { maxRequests: 5, windowSeconds: 900 },
  otpVerifyIp: { maxRequests: 30, windowSeconds: 900 },
  otpVerifyPhone: { maxRequests: 10, windowSeconds: 900 },
} as const;

export interface RequestMetadata {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface IssuedSessionResult {
  response: OtpVerifyResponse;
  accessToken: string;
  rawRefreshToken: string;
  csrfToken: string;
}

export interface RefreshSessionResult {
  sessionId: string;
  accessToken: string;
  rawRefreshToken: string;
  csrfToken: string;
}

interface LockedChallengeRow {
  id: string;
  otpSalt: string;
  otpHash: string;
  expiresAt: Date;
  attemptCount: number;
  maxAttempts: number;
}

interface LockedRefreshRow {
  tokenId: string;
  userId: string;
  sessionId: string;
  generation: number;
  tokenExpiresAt: Date;
  usedAt: Date | null;
  tokenRevokedAt: Date | null;
  sessionStatus: string;
  sessionExpiresAt: Date;
  userTokenVersion: number;
  userStatus: string;
}

function hashUserAgent(userAgent: string | null): string | null {
  if (!userAgent) {
    return null;
  }
  return crypto.createHash('sha256').update(userAgent).digest('hex');
}

function toAuthUserDto(user: {
  id: string;
  phoneE164: string;
  email: string | null;
  fullName: string | null;
  platformRole: PlatformRole | string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: Date;
}): AuthUserDto {
  return {
    id: user.id,
    phoneE164: user.phoneE164,
    email: user.email,
    fullName: user.fullName,
    platformRole: user.platformRole as PlatformRole,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
  };
}

function isUniqueViolationOnEmail(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  if (error.code !== 'P2002') {
    return false;
  }
  return error.message.toLowerCase().includes('email');
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(APP_ENV) private readonly env: ApiEnv,
    @Inject(APP_LOGGER) private readonly logger: AppLogger,
    @Inject(OTP_DELIVERY_PROVIDER) private readonly otpDeliveryProvider: OtpDeliveryProvider,
    private readonly databaseService: DatabaseService,
    private readonly rateLimitService: RateLimitService,
    private readonly sessionTokensService: SessionTokensService,
    private readonly auditService: AuditService,
    private readonly queueService: QueueService,
  ) {}

  async requestOtp(dto: RequestOtpDto, meta: RequestMetadata): Promise<OtpRequestResponse> {
    const phoneE164 = dto.phone;
    const purpose = dto.purpose;

    await this.rateLimitService.enforceLimit({
      bucket: 'auth:otp:ip',
      identifier: meta.ipAddress ?? 'unknown',
      maxRequests: AUTH_RATE_LIMITS.otpRequestIp.maxRequests,
      windowSeconds: AUTH_RATE_LIMITS.otpRequestIp.windowSeconds,
    });

    await this.rateLimitService.enforceLimit({
      bucket: 'auth:otp:phone',
      identifier: phoneE164,
      maxRequests: AUTH_RATE_LIMITS.otpRequestPhone.maxRequests,
      windowSeconds: AUTH_RATE_LIMITS.otpRequestPhone.windowSeconds,
    });

    await this.rateLimitService.checkAndSetCooldown({
      bucket: 'auth:otp:cooldown',
      identifier: `${purpose}:${phoneE164}`,
      cooldownSeconds: this.env.OTP_RESEND_COOLDOWN_SECONDS,
    });

    const otp = generateOtpCode();
    const salt = generateSalt();
    const otpHash = hashOtp(this.env.OTP_HMAC_SECRET, salt, otp);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.env.OTP_TTL_SECONDS * 1000);
    const encryptedOtp = encryptOtpForOutbox(this.env.OTP_DELIVERY_ENCRYPTION_KEY, otp);

    const { challengeId, outboxEventId } = await runInTransaction(
      this.databaseService.client,
      async (tx) => {
        const previousChallenges = await tx.otpChallenge.findMany({
          where: {
            phoneE164,
            purpose,
            consumedAt: null,
            invalidatedAt: null,
          },
          select: { id: true },
        });

        if (previousChallenges.length > 0) {
          const previousIds = previousChallenges.map((c) => c.id);
          await tx.otpChallenge.updateMany({
            where: { id: { in: previousIds } },
            data: { invalidatedAt: now },
          });
          await tx.otpChallenge.updateMany({
            where: {
              id: { in: previousIds },
              deliveryStatus: { in: ['PENDING', 'FAILED'] },
            },
            data: { deliveryStatus: 'SKIPPED' },
          });
          await tx.outboxEvent.updateMany({
            where: {
              aggregateType: 'OtpChallenge',
              aggregateId: { in: previousIds },
              status: { in: ['PENDING', 'FAILED', 'PROCESSING'] },
            },
            data: {
              status: 'FAILED',
              lastError: 'Superseded by a newer OTP request',
              payload: { scrubbed: true, reason: 'superseded' },
            },
          });
        }

        const challenge = await tx.otpChallenge.create({
          data: {
            phoneE164,
            purpose,
            otpHash,
            otpSalt: salt,
            expiresAt,
            maxAttempts: this.env.OTP_MAX_ATTEMPTS,
            deliveryStatus: 'PENDING',
            deliveryAttempts: 0,
            requestIp: meta.ipAddress,
            deviceFingerprintHash: hashUserAgent(meta.userAgent),
          },
          select: { id: true },
        });

        const outbox = await tx.outboxEvent.create({
          data: {
            aggregateType: 'OtpChallenge',
            aggregateId: challenge.id,
            eventType: 'auth.otp.delivery_requested',
            payload: {
              challengeId: challenge.id,
              phoneE164,
              purpose,
              expiresAt: expiresAt.toISOString(),
              encryptedOtp: {
                alg: encryptedOtp.alg,
                iv: encryptedOtp.iv,
                tag: encryptedOtp.tag,
                ct: encryptedOtp.ct,
              },
            },
            status: 'PENDING',
          },
          select: { id: true },
        });

        await this.auditService.record(
          {
            actorType: 'ANONYMOUS',
            action: 'auth.otp.requested',
            resourceType: 'OtpChallenge',
            resourceId: challenge.id,
            ipAddress: meta.ipAddress,
            metadata: {
              maskedPhone: maskPhoneE164(phoneE164),
              purpose,
            },
          },
          tx,
        );

        return { challengeId: challenge.id, outboxEventId: outbox.id };
      },
    );

    // External dispatch runs strictly outside the DB transaction so an external SMS
    // call cannot be rolled back inside DB locks or hold transactions open.
    try {
      const dispatch = await this.otpDeliveryProvider.sendOtp({
        phoneE164,
        otp,
        challengeId,
        expiresAt,
      });

      await runInTransaction(this.databaseService.client, async (tx) => {
        await tx.otpChallenge.updateMany({
          where: {
            id: challengeId,
            consumedAt: null,
            invalidatedAt: null,
            deliveryStatus: { in: ['PENDING', 'FAILED'] },
          },
          data: {
            deliveryStatus: 'SENT',
            deliveryAttempts: { increment: 1 },
            providerMessageId: dispatch.providerMessageId,
            sentAt: new Date(),
            lastDeliveryError: null,
          },
        });
        await tx.outboxEvent.updateMany({
          where: {
            id: outboxEventId,
            status: { in: ['PENDING', 'FAILED', 'PROCESSING'] },
          },
          data: {
            status: 'PROCESSED',
            processedAt: new Date(),
            attempts: { increment: 1 },
            payload: {
              challengeId,
              maskedPhone: maskPhoneE164(phoneE164),
              providerMessageId: dispatch.providerMessageId,
              scrubbed: true,
            },
          },
        });
      });
    } catch (error) {
      const errMessage = error instanceof Error ? error.message.slice(0, 500) : 'Delivery failed';
      this.logger.warn(
        {
          challengeId,
          maskedPhone: maskPhoneE164(phoneE164),
          err: errMessage,
        },
        'Initial OTP delivery failed; checking active challenge state before queueing retry',
      );

      const markedForRetry = await runInTransaction(this.databaseService.client, async (tx) => {
        const updated = await tx.otpChallenge.updateMany({
          where: {
            id: challengeId,
            consumedAt: null,
            invalidatedAt: null,
            expiresAt: { gt: new Date() },
            deliveryStatus: { in: ['PENDING', 'FAILED'] },
          },
          data: {
            deliveryStatus: 'FAILED',
            deliveryAttempts: { increment: 1 },
            lastDeliveryError: errMessage,
          },
        });

        if (updated.count === 0) {
          return false;
        }

        await tx.outboxEvent.updateMany({
          where: {
            id: outboxEventId,
            status: { in: ['PENDING', 'FAILED'] },
          },
          data: {
            attempts: { increment: 1 },
            lastError: errMessage,
          },
        });
        return true;
      });

      if (markedForRetry) {
        await this.queueService
          .enqueueOtpDeliveryRetry({
            challengeId,
            outboxEventId,
            correlationId: getCorrelationId() ?? challengeId,
          })
          .catch((queueErr: unknown) => {
            this.logger.error(
              {
                challengeId,
                outboxEventId,
                err: queueErr instanceof Error ? queueErr.message : String(queueErr),
              },
              'Failed to enqueue OTP delivery retry job; pending outbox event preserved',
            );
          });
      }
    }

    return {
      accepted: true,
      cooldownSeconds: this.env.OTP_RESEND_COOLDOWN_SECONDS,
      expiresInSeconds: this.env.OTP_TTL_SECONDS,
    };
  }

  async verifyOtp(dto: VerifyOtpDto, meta: RequestMetadata): Promise<IssuedSessionResult> {
    const phoneE164 = dto.phone;
    const purpose = dto.purpose;

    await this.rateLimitService.enforceLimit({
      bucket: 'auth:otp_verify:ip',
      identifier: meta.ipAddress ?? 'unknown',
      maxRequests: AUTH_RATE_LIMITS.otpVerifyIp.maxRequests,
      windowSeconds: AUTH_RATE_LIMITS.otpVerifyIp.windowSeconds,
    });

    await this.rateLimitService.enforceLimit({
      bucket: 'auth:otp_verify:phone',
      identifier: phoneE164,
      maxRequests: AUTH_RATE_LIMITS.otpVerifyPhone.maxRequests,
      windowSeconds: AUTH_RATE_LIMITS.otpVerifyPhone.windowSeconds,
    });

    const rawRefreshToken = this.sessionTokensService.generateOpaqueToken();
    const refreshTokenHash = this.sessionTokensService.hashOpaqueToken(rawRefreshToken);
    const now = new Date();
    const refreshExpiresAt = new Date(
      now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    type VerifyTxResult =
      | { ok: false; errorType: 'UNAUTHORIZED' | 'FORBIDDEN'; message: string }
      | {
          ok: true;
          sessionId: string;
          tokenVersion: number;
          user: AuthUserDto;
        };

    let txResult: VerifyTxResult;
    try {
      txResult = await runInTransaction(this.databaseService.client, async (tx) => {
        const rows = await tx.$queryRaw<LockedChallengeRow[]>`
          SELECT
            id,
            otp_salt AS "otpSalt",
            otp_hash AS "otpHash",
            expires_at AS "expiresAt",
            attempt_count AS "attemptCount",
            max_attempts AS "maxAttempts"
          FROM otp_challenges
          WHERE phone_e164 = ${phoneE164}
            AND purpose = ${purpose}::"OtpPurpose"
            AND consumed_at IS NULL
            AND invalidated_at IS NULL
          ORDER BY created_at DESC
          LIMIT 1
          FOR UPDATE
        `;

        const challenge = rows[0];
        if (!challenge) {
          await this.auditService.record(
            {
              actorType: 'ANONYMOUS',
              action: 'auth.otp.verify_failed',
              resourceType: 'OtpChallenge',
              ipAddress: meta.ipAddress,
              metadata: { maskedPhone: maskPhoneE164(phoneE164), reason: 'no_active_challenge' },
            },
            tx,
          );
          return { ok: false, errorType: 'UNAUTHORIZED', message: 'Invalid or expired OTP' };
        }

        const scrubOutbox = async (reason: string): Promise<void> => {
          await tx.outboxEvent.updateMany({
            where: {
              aggregateType: 'OtpChallenge',
              aggregateId: challenge.id,
              status: { in: ['PENDING', 'FAILED', 'PROCESSING'] },
            },
            data: {
              status: 'FAILED',
              lastError: reason,
              payload: { scrubbed: true, reason },
            },
          });
        };

        if (challenge.expiresAt <= now) {
          await tx.otpChallenge.update({
            where: { id: challenge.id },
            data: { invalidatedAt: now },
          });
          await tx.otpChallenge.updateMany({
            where: {
              id: challenge.id,
              deliveryStatus: { in: ['PENDING', 'FAILED'] },
            },
            data: { deliveryStatus: 'SKIPPED' },
          });
          await scrubOutbox('Challenge expired');
          await this.auditService.record(
            {
              actorType: 'ANONYMOUS',
              action: 'auth.otp.verify_failed',
              resourceType: 'OtpChallenge',
              resourceId: challenge.id,
              ipAddress: meta.ipAddress,
              metadata: { maskedPhone: maskPhoneE164(phoneE164), reason: 'expired' },
            },
            tx,
          );
          return { ok: false, errorType: 'UNAUTHORIZED', message: 'Invalid or expired OTP' };
        }

        if (challenge.attemptCount >= challenge.maxAttempts) {
          await tx.otpChallenge.update({
            where: { id: challenge.id },
            data: { invalidatedAt: now },
          });
          await tx.otpChallenge.updateMany({
            where: {
              id: challenge.id,
              deliveryStatus: { in: ['PENDING', 'FAILED'] },
            },
            data: { deliveryStatus: 'SKIPPED' },
          });
          await scrubOutbox('Verification attempt limit exceeded');
          await this.auditService.record(
            {
              actorType: 'ANONYMOUS',
              action: 'auth.otp.verify_failed',
              resourceType: 'OtpChallenge',
              resourceId: challenge.id,
              ipAddress: meta.ipAddress,
              metadata: { maskedPhone: maskPhoneE164(phoneE164), reason: 'max_attempts_exceeded' },
            },
            tx,
          );
          return { ok: false, errorType: 'UNAUTHORIZED', message: 'Invalid or expired OTP' };
        }

        const matched = verifyOtpHash(
          this.env.OTP_HMAC_SECRET,
          challenge.otpSalt,
          dto.otp,
          challenge.otpHash,
        );

        const nextAttemptCount = challenge.attemptCount + 1;
        if (!matched) {
          const exhausted = nextAttemptCount >= challenge.maxAttempts;
          await tx.otpChallenge.update({
            where: { id: challenge.id },
            data: {
              attemptCount: nextAttemptCount,
              ...(exhausted ? { invalidatedAt: now } : {}),
            },
          });
          if (exhausted) {
            await scrubOutbox('Verification attempt limit exceeded');
          }
          await this.auditService.record(
            {
              actorType: 'ANONYMOUS',
              action: 'auth.otp.verify_failed',
              resourceType: 'OtpChallenge',
              resourceId: challenge.id,
              ipAddress: meta.ipAddress,
              metadata: {
                maskedPhone: maskPhoneE164(phoneE164),
                reason: 'mismatch',
                attemptCount: nextAttemptCount,
                exhausted,
              },
            },
            tx,
          );
          return { ok: false, errorType: 'UNAUTHORIZED', message: 'Invalid or expired OTP' };
        }

        await tx.otpChallenge.update({
          where: { id: challenge.id },
          data: {
            attemptCount: nextAttemptCount,
            consumedAt: now,
          },
        });

        await tx.outboxEvent.updateMany({
          where: {
            aggregateType: 'OtpChallenge',
            aggregateId: challenge.id,
            status: 'PENDING',
          },
          data: {
            status: 'PROCESSED',
            processedAt: now,
            payload: { scrubbed: true, reason: 'consumed_before_retry' },
          },
        });

        let user = await tx.user.findUnique({
          where: { phoneE164 },
          select: {
            id: true,
            phoneE164: true,
            email: true,
            fullName: true,
            platformRole: true,
            status: true,
            tokenVersion: true,
            createdAt: true,
          },
        });

        let isNewUser = false;
        if (!user) {
          isNewUser = true;
          user = await tx.user.create({
            data: {
              phoneE164,
              email: dto.email ?? null,
              fullName: dto.fullName ?? null,
              platformRole: 'CUSTOMER',
              status: 'ACTIVE',
            },
            select: {
              id: true,
              phoneE164: true,
              email: true,
              fullName: true,
              platformRole: true,
              status: true,
              tokenVersion: true,
              createdAt: true,
            },
          });
        } else if (user.status !== 'ACTIVE') {
          await this.auditService.record(
            {
              actorId: user.id,
              actorType: 'USER',
              action: 'auth.login.denied_suspended',
              resourceType: 'User',
              resourceId: user.id,
              ipAddress: meta.ipAddress,
            },
            tx,
          );
          return { ok: false, errorType: 'FORBIDDEN', message: 'Account is suspended' };
        }

        const session = await tx.userSession.create({
          data: {
            userId: user.id,
            status: 'ACTIVE',
            expiresAt: refreshExpiresAt,
            userAgentHash: hashUserAgent(meta.userAgent),
            ipAddress: meta.ipAddress,
            lastActiveAt: now,
          },
          select: {
            id: true,
          },
        });

        await tx.refreshToken.create({
          data: {
            userId: user.id,
            sessionId: session.id,
            tokenHash: refreshTokenHash,
            generation: 1,
            expiresAt: refreshExpiresAt,
          },
        });

        await this.auditService.record(
          {
            actorId: user.id,
            actorType: 'USER',
            action: 'auth.otp.verified',
            resourceType: 'OtpChallenge',
            resourceId: challenge.id,
            ipAddress: meta.ipAddress,
            metadata: {
              sessionId: session.id,
              isNewUser,
            },
          },
          tx,
        );

        await this.auditService.record(
          {
            actorId: user.id,
            actorType: 'USER',
            action: 'auth.session.created',
            resourceType: 'UserSession',
            resourceId: session.id,
            ipAddress: meta.ipAddress,
          },
          tx,
        );

        return {
          ok: true,
          sessionId: session.id,
          tokenVersion: user.tokenVersion,
          user: toAuthUserDto(user),
        };
      });
    } catch (error) {
      if (isUniqueViolationOnEmail(error)) {
        throw new ConflictException({
          code: ErrorCode.CONFLICT,
          message: 'Email address is already associated with another account',
        });
      }
      throw error;
    }

    if (!txResult.ok) {
      if (txResult.errorType === 'FORBIDDEN') {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: txResult.message,
        });
      }
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: txResult.message,
      });
    }

    const accessToken = this.sessionTokensService.signAccessToken({
      sub: txResult.user.id,
      sid: txResult.sessionId,
      tv: txResult.tokenVersion,
    });
    const csrfToken = this.sessionTokensService.generateOpaqueToken();

    return {
      response: {
        user: txResult.user,
        sessionId: txResult.sessionId,
      },
      accessToken,
      rawRefreshToken,
      csrfToken,
    };
  }

  async refreshSession(
    rawRefreshToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<RefreshSessionResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Refresh token missing',
      });
    }

    const presentedHash = this.sessionTokensService.hashOpaqueToken(rawRefreshToken);
    const nextRawRefreshToken = this.sessionTokensService.generateOpaqueToken();
    const nextRefreshHash = this.sessionTokensService.hashOpaqueToken(nextRawRefreshToken);
    const now = new Date();
    const nextExpiresAt = new Date(
      now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    type RefreshTxResult =
      | { ok: false; message: string }
      | { ok: true; userId: string; sessionId: string; tokenVersion: number };

    const txResult: RefreshTxResult = await runInTransaction(
      this.databaseService.client,
      async (tx) => {
        const rows = await tx.$queryRaw<LockedRefreshRow[]>`
          SELECT
            rt.id AS "tokenId",
            rt.user_id AS "userId",
            rt.session_id AS "sessionId",
            rt.generation AS "generation",
            rt.expires_at AS "tokenExpiresAt",
            rt.used_at AS "usedAt",
            rt.revoked_at AS "tokenRevokedAt",
            us.status::text AS "sessionStatus",
            us.expires_at AS "sessionExpiresAt",
            u.token_version AS "userTokenVersion",
            u.status::text AS "userStatus"
          FROM refresh_tokens rt
          INNER JOIN user_sessions us ON us.id = rt.session_id
          INNER JOIN users u ON u.id = rt.user_id
          WHERE rt.token_hash = ${presentedHash}
          LIMIT 1
          FOR UPDATE OF rt, us
        `;

        const row = rows[0];
        if (!row) {
          return { ok: false, message: 'Invalid refresh token' };
        }

        if (row.usedAt !== null || row.tokenRevokedAt !== null) {
          // Reuse of an already-rotated or revoked refresh token: treat session as compromised.
          await tx.userSession.update({
            where: { id: row.sessionId },
            data: {
              status: 'COMPROMISED',
              revokedAt: now,
              revokedReason: 'refresh_token_reuse_detected',
            },
          });

          await tx.refreshToken.updateMany({
            where: {
              sessionId: row.sessionId,
              revokedAt: null,
            },
            data: { revokedAt: now },
          });

          await this.auditService.record(
            {
              actorId: row.userId,
              actorType: 'USER',
              action: 'auth.session.compromised_reuse_detected',
              resourceType: 'UserSession',
              resourceId: row.sessionId,
              ipAddress: meta.ipAddress,
              metadata: {
                tokenId: row.tokenId,
                generation: row.generation,
              },
            },
            tx,
          );

          return { ok: false, message: 'Refresh token reuse detected; session revoked' };
        }

        if (
          row.sessionStatus !== 'ACTIVE' ||
          row.userStatus !== 'ACTIVE' ||
          row.tokenExpiresAt <= now ||
          row.sessionExpiresAt <= now
        ) {
          if (row.sessionStatus === 'ACTIVE' && row.sessionExpiresAt <= now) {
            await tx.userSession.update({
              where: { id: row.sessionId },
              data: {
                status: 'REVOKED',
                revokedAt: now,
                revokedReason: 'session_expired',
              },
            });
          }
          await this.auditService.record(
            {
              actorId: row.userId,
              actorType: 'USER',
              action: 'auth.session.refresh_denied',
              resourceType: 'UserSession',
              resourceId: row.sessionId,
              ipAddress: meta.ipAddress,
              metadata: {
                sessionStatus: row.sessionStatus,
                userStatus: row.userStatus,
              },
            },
            tx,
          );
          return { ok: false, message: 'Session is expired or inactive' };
        }

        const nextGeneration = row.generation + 1;

        const replacement = await tx.refreshToken.create({
          data: {
            userId: row.userId,
            sessionId: row.sessionId,
            tokenHash: nextRefreshHash,
            generation: nextGeneration,
            expiresAt: nextExpiresAt,
          },
          select: { id: true },
        });

        await tx.refreshToken.update({
          where: { id: row.tokenId },
          data: {
            usedAt: now,
            replacedById: replacement.id,
          },
        });

        await tx.userSession.update({
          where: { id: row.sessionId },
          data: {
            expiresAt: nextExpiresAt,
            lastActiveAt: now,
            ipAddress: meta.ipAddress,
            userAgentHash: hashUserAgent(meta.userAgent),
          },
        });

        await this.auditService.record(
          {
            actorId: row.userId,
            actorType: 'USER',
            action: 'auth.session.refreshed',
            resourceType: 'UserSession',
            resourceId: row.sessionId,
            ipAddress: meta.ipAddress,
            metadata: { generation: nextGeneration },
          },
          tx,
        );

        return {
          ok: true,
          userId: row.userId,
          sessionId: row.sessionId,
          tokenVersion: row.userTokenVersion,
        };
      },
    );

    if (!txResult.ok) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: txResult.message,
      });
    }

    const accessToken = this.sessionTokensService.signAccessToken({
      sub: txResult.userId,
      sid: txResult.sessionId,
      tv: txResult.tokenVersion,
    });
    const csrfToken = this.sessionTokensService.generateOpaqueToken();

    return {
      sessionId: txResult.sessionId,
      accessToken,
      rawRefreshToken: nextRawRefreshToken,
      csrfToken,
    };
  }

  async logout(auth: AuthenticatedUserContext, meta: RequestMetadata): Promise<void> {
    const now = new Date();
    await runInTransaction(this.databaseService.client, async (tx) => {
      await tx.userSession.updateMany({
        where: {
          id: auth.sessionId,
          userId: auth.userId,
          status: 'ACTIVE',
        },
        data: {
          status: 'REVOKED',
          revokedAt: now,
          revokedReason: 'user_logout',
        },
      });

      await tx.refreshToken.updateMany({
        where: {
          sessionId: auth.sessionId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      await this.auditService.record(
        {
          actorId: auth.userId,
          actorType: 'USER',
          action: 'auth.session.revoked',
          resourceType: 'UserSession',
          resourceId: auth.sessionId,
          ipAddress: meta.ipAddress,
          metadata: { reason: 'user_logout' },
        },
        tx,
      );
    });
  }

  async getMe(auth: AuthenticatedUserContext): Promise<AuthMeResponse> {
    const user = await this.databaseService.client.user.findUnique({
      where: { id: auth.userId },
      select: {
        id: true,
        phoneE164: true,
        email: true,
        fullName: true,
        platformRole: true,
        status: true,
        createdAt: true,
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Authenticated user not active',
      });
    }

    return {
      user: toAuthUserDto(user),
      sessionId: auth.sessionId,
      // Business memberships are introduced in M2 Phase 2.
      memberships: [],
    };
  }
}
