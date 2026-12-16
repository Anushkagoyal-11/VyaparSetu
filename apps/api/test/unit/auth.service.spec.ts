import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { loadApiEnv } from '@vyaparsetu/config';
import { Prisma } from '@vyaparsetu/database';
import { type AppLogger } from '@vyaparsetu/logger';
import { PlatformRole } from '@vyaparsetu/shared-types';
import { type AuditService } from '../../src/modules/audit/audit.service';
import { AuthService } from '../../src/modules/auth/auth.service';
import { hashOtp } from '../../src/modules/auth/otp-crypto';
import {
  type OtpDeliveryProvider,
  type OtpDispatchPayload,
} from '../../src/modules/auth/otp-delivery.provider';
import { type RateLimitService } from '../../src/modules/auth/rate-limit.service';
import { SessionTokensService } from '../../src/modules/auth/session-tokens.service';
import { type DatabaseService } from '../../src/modules/database/database.service';
import { type QueueService } from '../../src/modules/queue/queue.service';

describe('AuthService unit tests', () => {
  const env = loadApiEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/vyaparsetu',
    REDIS_URL: 'redis://localhost:6379',
  });
  const sessionTokensService = new SessionTokensService(env);

  function createHarness() {
    type FirstArgMock = jest.Mock<Promise<unknown>, [Record<string, unknown>]>;
    const challengeFindMany = jest.fn().mockResolvedValue([]);
    const challengeUpdateMany = jest.fn().mockResolvedValue({ count: 1 }) as FirstArgMock;
    const challengeCreate = jest.fn().mockResolvedValue({ id: 'chal-1' }) as FirstArgMock;
    const challengeUpdate = jest.fn().mockResolvedValue({ id: 'chal-1' }) as FirstArgMock;
    const outboxUpdateMany = jest.fn().mockResolvedValue({ count: 1 }) as FirstArgMock;
    const outboxCreate = jest.fn().mockResolvedValue({ id: 'outbox-1' });
    const outboxUpdate = jest.fn().mockResolvedValue({ id: 'outbox-1' }) as FirstArgMock;
    const userFindUnique = jest.fn();
    const userCreate = jest.fn();
    const sessionCreate = jest.fn().mockResolvedValue({ id: 'sess-1' });
    const sessionUpdate = jest.fn().mockResolvedValue({ id: 'sess-1' }) as FirstArgMock;
    const sessionUpdateMany = jest.fn().mockResolvedValue({ count: 1 }) as FirstArgMock;
    const rtCreate = jest.fn().mockResolvedValue({ id: 'rt-new' }) as FirstArgMock;
    const rtUpdate = jest.fn().mockResolvedValue({ id: 'rt-old' }) as FirstArgMock;
    const rtUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const queryRaw = jest.fn();

    const tx = {
      otpChallenge: {
        findMany: challengeFindMany,
        updateMany: challengeUpdateMany,
        create: challengeCreate,
        update: challengeUpdate,
      },
      outboxEvent: {
        updateMany: outboxUpdateMany,
        create: outboxCreate,
        update: outboxUpdate,
      },
      user: {
        findUnique: userFindUnique,
        create: userCreate,
      },
      userSession: {
        create: sessionCreate,
        update: sessionUpdate,
        updateMany: sessionUpdateMany,
      },
      refreshToken: {
        create: rtCreate,
        update: rtUpdate,
        updateMany: rtUpdateMany,
      },
      $queryRaw: queryRaw,
    };

    const clientChallengeUpdate = jest.fn().mockResolvedValue({ id: 'chal-1' }) as FirstArgMock;
    const clientOutboxUpdate = jest.fn().mockResolvedValue({ id: 'outbox-1' });
    const clientUserFindUnique = jest.fn();

    const client = {
      $transaction: jest.fn((arg: unknown) => {
        if (typeof arg === 'function') {
          return (arg as (t: typeof tx) => unknown)(tx);
        }
        return Promise.all(arg as Promise<unknown>[]);
      }),
      otpChallenge: {
        update: clientChallengeUpdate,
      },
      outboxEvent: {
        update: clientOutboxUpdate,
      },
      user: {
        findUnique: clientUserFindUnique,
      },
    };

    const databaseService = { client } as unknown as DatabaseService;
    const rateLimitService = {
      enforceLimit: jest.fn().mockResolvedValue(undefined),
      checkAndSetCooldown: jest.fn().mockResolvedValue(undefined),
    } as unknown as RateLimitService;
    const auditRecordMock = jest.fn().mockResolvedValue(undefined);
    const auditService = {
      record: auditRecordMock,
    } as unknown as AuditService;
    const sendOtpMock = jest
      .fn<Promise<{ providerMessageId: string }>, [OtpDispatchPayload]>()
      .mockResolvedValue({ providerMessageId: 'sim-123' });
    const otpDeliveryProvider: OtpDeliveryProvider = {
      sendOtp: sendOtpMock,
    };
    const enqueueRetryMock = jest.fn().mockResolvedValue('job-1') as jest.Mock<
      Promise<string>,
      [Record<string, unknown>]
    >;
    const queueService = {
      enqueueOtpDeliveryRetry: enqueueRetryMock,
    } as unknown as QueueService;
    const loggerInfoMock = jest.fn();
    const logger = {
      info: loggerInfoMock,
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as AppLogger;

    const service = new AuthService(
      env,
      logger,
      otpDeliveryProvider,
      databaseService,
      rateLimitService,
      sessionTokensService,
      auditService,
      queueService,
    );

    return {
      service,
      tx,
      client,
      challengeFindMany,
      challengeCreate,
      challengeUpdate,
      challengeUpdateMany,
      outboxUpdate,
      outboxUpdateMany,
      clientChallengeUpdate,
      userFindUnique,
      userCreate,
      clientUserFindUnique,
      sessionUpdate,
      sessionUpdateMany,
      rtCreate,
      rtUpdate,
      queryRaw,
      auditRecordMock,
      sendOtpMock,
      enqueueRetryMock,
      loggerInfoMock,
    };
  }

  const meta = { ipAddress: '127.0.0.1', userAgent: 'Jest' };

  it('persists hashed OTP challenge and scrubs outbox payload after successful delivery', async () => {
    const harness = createHarness();
    const res = await harness.service.requestOtp(
      { phone: '+919876543210', purpose: 'LOGIN_OR_REGISTER' },
      meta,
    );

    expect(res).toEqual({
      accepted: true,
      cooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      expiresInSeconds: env.OTP_TTL_SECONDS,
    });
    expect(harness.sendOtpMock).toHaveBeenCalledTimes(1);
    const dispatchedOtp = harness.sendOtpMock.mock.calls[0]?.[0]?.otp ?? '';
    expect(dispatchedOtp).toMatch(/^\d{6}$/);

    const createdArgs = harness.challengeCreate.mock.calls[0]?.[0] as {
      data: { otpHash: string; otpSalt: string };
    };
    expect(createdArgs.data.otpHash).toBe(
      hashOtp(env.OTP_HMAC_SECRET, createdArgs.data.otpSalt, dispatchedOtp),
    );
    expect(JSON.stringify(harness.auditRecordMock.mock.calls)).not.toContain(dispatchedOtp);
    expect(JSON.stringify(harness.loggerInfoMock.mock.calls)).not.toContain(dispatchedOtp);

    const outboxUpdateArgs = harness.outboxUpdateMany.mock.calls.at(-1)?.[0] as {
      data: { status: string; payload: { scrubbed?: boolean } };
    };
    expect(outboxUpdateArgs.data.status).toBe('PROCESSED');
    expect(outboxUpdateArgs.data.payload.scrubbed).toBe(true);
  });

  it('marks delivery FAILED and enqueues retry when OTP provider fails without rolling back challenge', async () => {
    const harness = createHarness();
    harness.challengeUpdateMany.mockResolvedValueOnce({ count: 1 });
    harness.sendOtpMock.mockRejectedValueOnce(new Error('SMS upstream timeout'));

    const res = await harness.service.requestOtp(
      { phone: '+919876543210', purpose: 'LOGIN_OR_REGISTER' },
      meta,
    );

    expect(res.accepted).toBe(true);
    const txUpdateArgs = harness.challengeUpdateMany.mock.calls.at(-1)?.[0] as {
      data: { deliveryStatus: string; lastDeliveryError: string };
    };
    expect(txUpdateArgs.data.deliveryStatus).toBe('FAILED');
    expect(txUpdateArgs.data.lastDeliveryError).toBe('SMS upstream timeout');
    expect(harness.enqueueRetryMock).toHaveBeenCalledTimes(1);
    const retryArgs = harness.enqueueRetryMock.mock.calls[0]?.[0] as {
      challengeId: string;
      outboxEventId: string;
    };
    expect(retryArgs.challengeId).toBe('chal-1');
    expect(retryArgs.outboxEventId).toBe('outbox-1');
  });

  it('preserves SENT delivery status while invalidating superseded challenges and transitioning PENDING/FAILED to SKIPPED', async () => {
    const harness = createHarness();
    harness.challengeFindMany.mockResolvedValueOnce([{ id: 'chal-prev-1' }, { id: 'chal-prev-2' }]);

    await harness.service.requestOtp(
      { phone: '+919876543210', purpose: 'LOGIN_OR_REGISTER' },
      meta,
    );

    const invalidateCall = harness.challengeUpdateMany.mock.calls[0]?.[0] as {
      where: { id: { in: string[] } };
      data: { invalidatedAt: Date; deliveryStatus?: string };
    };
    expect(invalidateCall.where.id.in).toEqual(['chal-prev-1', 'chal-prev-2']);
    expect(invalidateCall.data.invalidatedAt).toBeInstanceOf(Date);
    expect(invalidateCall.data.deliveryStatus).toBeUndefined();

    const skipCall = harness.challengeUpdateMany.mock.calls[1]?.[0] as {
      where: { id: { in: string[] }; deliveryStatus: { in: string[] } };
      data: { deliveryStatus: string };
    };
    expect(skipCall.where.id.in).toEqual(['chal-prev-1', 'chal-prev-2']);
    expect(skipCall.where.deliveryStatus.in).toEqual(['PENDING', 'FAILED']);
    expect(skipCall.data.deliveryStatus).toBe('SKIPPED');
  });

  it('does not enqueue retry if challenge was invalidated or consumed while initial send was in flight', async () => {
    const harness = createHarness();
    harness.challengeUpdateMany.mockResolvedValueOnce({ count: 0 });
    harness.sendOtpMock.mockRejectedValueOnce(new Error('SMS upstream timeout'));

    await expect(
      harness.service.requestOtp({ phone: '+919876543210', purpose: 'LOGIN_OR_REGISTER' }, meta),
    ).resolves.toMatchObject({ accepted: true });

    expect(harness.enqueueRetryMock).not.toHaveBeenCalled();
  });

  it('increments attemptCount on wrong OTP and invalidates on exhaustion without transaction rollback', async () => {
    const harness = createHarness();
    const salt = '00112233445566778899aabbccddeeff';
    harness.queryRaw.mockResolvedValue([
      {
        id: 'chal-1',
        otpSalt: salt,
        otpHash: hashOtp(env.OTP_HMAC_SECRET, salt, '111111'),
        expiresAt: new Date(Date.now() + 60_000),
        attemptCount: 4,
        maxAttempts: 5,
      },
    ]);

    await expect(
      harness.service.verifyOtp(
        { phone: '+919876543210', otp: '999999', purpose: 'LOGIN_OR_REGISTER' },
        meta,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const updateArgs = harness.challengeUpdate.mock.calls[0]?.[0] as {
      where: { id: string };
      data: { attemptCount: number; invalidatedAt?: Date };
    };
    expect(updateArgs.where.id).toBe('chal-1');
    expect(updateArgs.data.attemptCount).toBe(5);
    expect(updateArgs.data.invalidatedAt).toBeInstanceOf(Date);
  });

  it('rejects expired OTP challenges and suspended accounts', async () => {
    const harness = createHarness();
    harness.queryRaw.mockResolvedValueOnce([
      {
        id: 'chal-exp',
        otpSalt: 'salt',
        otpHash: 'hash',
        expiresAt: new Date(Date.now() - 1000),
        attemptCount: 0,
        maxAttempts: 5,
      },
    ]);

    await expect(
      harness.service.verifyOtp(
        { phone: '+919876543210', otp: '123456', purpose: 'LOGIN_OR_REGISTER' },
        meta,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const salt = '00112233445566778899aabbccddeeff';
    harness.queryRaw.mockResolvedValueOnce([
      {
        id: 'chal-2',
        otpSalt: salt,
        otpHash: hashOtp(env.OTP_HMAC_SECRET, salt, '222222'),
        expiresAt: new Date(Date.now() + 60_000),
        attemptCount: 0,
        maxAttempts: 5,
      },
    ]);
    harness.userFindUnique.mockResolvedValueOnce({
      id: 'user-susp',
      phoneE164: '+919876543210',
      email: null,
      fullName: null,
      platformRole: 'CUSTOMER',
      status: 'SUSPENDED',
      tokenVersion: 1,
      createdAt: new Date(),
    });

    await expect(
      harness.service.verifyOtp(
        { phone: '+919876543210', otp: '222222', purpose: 'LOGIN_OR_REGISTER' },
        meta,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('maps unique email collision to ConflictException during registration', async () => {
    const harness = createHarness();
    const salt = '00112233445566778899aabbccddeeff';
    harness.queryRaw.mockResolvedValueOnce([
      {
        id: 'chal-3',
        otpSalt: salt,
        otpHash: hashOtp(env.OTP_HMAC_SECRET, salt, '333333'),
        expiresAt: new Date(Date.now() + 60_000),
        attemptCount: 0,
        maxAttempts: 5,
      },
    ]);
    harness.userFindUnique.mockResolvedValueOnce(null);
    harness.userCreate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the constraint: users_email_lower_key',
        { code: 'P2002', clientVersion: '6.19.3' },
      ),
    );

    await expect(
      harness.service.verifyOtp(
        {
          phone: '+919876543210',
          otp: '333333',
          purpose: 'LOGIN_OR_REGISTER',
          email: 'taken@example.com',
        },
        meta,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rotates refresh tokens cleanly and marks session COMPROMISED on token reuse', async () => {
    const harness = createHarness();
    harness.queryRaw.mockResolvedValueOnce([
      {
        tokenId: 'rt-1',
        userId: 'user-1',
        sessionId: 'sess-1',
        generation: 1,
        tokenExpiresAt: new Date(Date.now() + 86_400_000),
        usedAt: null,
        tokenRevokedAt: null,
        sessionStatus: 'ACTIVE',
        sessionExpiresAt: new Date(Date.now() + 86_400_000),
        userTokenVersion: 1,
        userStatus: 'ACTIVE',
      },
    ]);

    const rotated = await harness.service.refreshSession('raw-token-1', meta);
    expect(rotated.sessionId).toBe('sess-1');
    expect(rotated.rawRefreshToken).not.toBe('raw-token-1');

    const rtCreateArgs = harness.rtCreate.mock.calls[0]?.[0] as {
      data: { generation: number };
    };
    expect(rtCreateArgs.data.generation).toBe(2);

    const rtUpdateArgs = harness.rtUpdate.mock.calls[0]?.[0] as {
      data: { replacedById: string };
    };
    expect(rtUpdateArgs.data.replacedById).toBe('rt-new');

    harness.queryRaw.mockResolvedValueOnce([
      {
        tokenId: 'rt-1',
        userId: 'user-1',
        sessionId: 'sess-1',
        generation: 1,
        tokenExpiresAt: new Date(Date.now() + 86_400_000),
        usedAt: new Date(),
        tokenRevokedAt: null,
        sessionStatus: 'ACTIVE',
        sessionExpiresAt: new Date(Date.now() + 86_400_000),
        userTokenVersion: 1,
        userStatus: 'ACTIVE',
      },
    ]);

    await expect(harness.service.refreshSession('raw-token-1', meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    const lastSessionUpdate = harness.sessionUpdate.mock.calls.at(-1)?.[0] as {
      where: { id: string };
      data: { status: string; revokedReason: string };
    };
    expect(lastSessionUpdate.where.id).toBe('sess-1');
    expect(lastSessionUpdate.data.status).toBe('COMPROMISED');
    expect(lastSessionUpdate.data.revokedReason).toBe('refresh_token_reuse_detected');
  });

  it('revokes session & refresh tokens on logout and returns user profile in getMe', async () => {
    const harness = createHarness();
    const auth = {
      userId: 'user-1',
      sessionId: 'sess-1',
      tokenVersion: 1,
      platformRole: PlatformRole.CUSTOMER,
      phoneE164: '+919876543210',
      email: null,
      fullName: 'Asha Store',
      status: 'ACTIVE' as const,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    await harness.service.logout(auth, meta);
    const revokeArgs = harness.sessionUpdateMany.mock.calls[0]?.[0] as {
      data: { status: string };
    };
    expect(revokeArgs.data.status).toBe('REVOKED');

    harness.clientUserFindUnique.mockResolvedValueOnce({
      id: 'user-1',
      phoneE164: '+919876543210',
      email: null,
      fullName: 'Asha Store',
      platformRole: 'CUSTOMER',
      status: 'ACTIVE',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    const me = await harness.service.getMe(auth);
    expect(me.sessionId).toBe('sess-1');
    expect(me.memberships).toEqual([]);
    expect(me.user.phoneE164).toBe('+919876543210');
  });
});
