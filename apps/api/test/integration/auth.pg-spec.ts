import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { loadApiEnv } from '@vyaparsetu/config';
import { createLogger } from '@vyaparsetu/logger';
import {
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type AuthMeResponse,
  type OtpVerifyResponse,
  ErrorCode,
} from '@vyaparsetu/shared-types';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/main';
import { APP_ENV, APP_LOGGER } from '../../src/modules/core/core.module';
import { DatabaseService } from '../../src/modules/database/database.service';
import {
  OTP_DELIVERY_PROVIDER,
  type OtpDeliveryProvider,
  type OtpDispatchPayload,
} from '../../src/modules/auth/otp-delivery.provider';
import { RedisService } from '../../src/modules/redis/redis.service';

type SupertestTarget = Parameters<typeof request>[0];

function extractCookies(setCookieHeader: string | string[] | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!setCookieHeader) {
    return cookies;
  }
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const raw of list) {
    const firstPart = raw.split(';')[0];
    if (!firstPart) {
      continue;
    }
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex > 0) {
      cookies[firstPart.slice(0, eqIndex).trim()] = decodeURIComponent(
        firstPart.slice(eqIndex + 1).trim(),
      );
    }
  }
  return cookies;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

describe('Auth & Session Security Integration (Real PostgreSQL + Redis)', () => {
  let app: INestApplication;
  let httpServer: SupertestTarget;
  let db: DatabaseService;
  let redis: RedisService;

  const sentOtps: OtpDispatchPayload[] = [];
  let shouldFailDelivery = false;

  const testPhones = [
    '+919900000101',
    '+919900000102',
    '+919900000103',
    '+919900000104',
    '+919900000105',
    '+919900000106',
    '+919900000107',
  ];

  const capturingProvider: OtpDeliveryProvider = {
    sendOtp(payload: OtpDispatchPayload) {
      if (shouldFailDelivery) {
        return Promise.reject(new Error('Simulated SMS provider outage'));
      }
      sentOtps.push(payload);
      return Promise.resolve({ providerMessageId: `test-capture-${payload.challengeId}` });
    },
  };

  async function cleanupTestState(): Promise<void> {
    sentOtps.length = 0;
    shouldFailDelivery = false;
    await db.client.refreshToken.deleteMany({
      where: { session: { user: { phoneE164: { in: testPhones } } } },
    });
    await db.client.userSession.deleteMany({
      where: { user: { phoneE164: { in: testPhones } } },
    });
    await db.client.user.deleteMany({
      where: { phoneE164: { in: testPhones } },
    });
    await db.client.otpChallenge.deleteMany({
      where: { phoneE164: { in: testPhones } },
    });
    await db.client.outboxEvent.deleteMany({
      where: { aggregateType: 'OtpChallenge' },
    });

    const redisClient = redis.client;
    if (redisClient.status === 'wait') {
      await redisClient.connect();
    }
    const keys = await redisClient.keys('rl:auth:*');
    const cooldownKeys = await redisClient.keys('cd:auth:*');
    const allKeys = [...keys, ...cooldownKeys];
    if (allKeys.length > 0) {
      await redisClient.del(...allKeys);
    }
  }

  beforeAll(async () => {
    const databaseUrl =
      process.env['DATABASE_URL'] ?? 'postgresql://postgres:postgres@localhost:5432/vyaparsetu';
    const redisUrl = process.env['REDIS_URL'] ?? 'redis://localhost:6379';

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
          DATABASE_URL: databaseUrl,
          REDIS_URL: redisUrl,
          APP_VERSION: '0.1.0',
          OTP_RESEND_COOLDOWN_SECONDS: '30',
        }),
      )
      .overrideProvider(APP_LOGGER)
      .useValue(createLogger({ service: 'vyaparsetu-api-pg-test', level: 'silent' }))
      .overrideProvider(OTP_DELIVERY_PROVIDER)
      .useValue(capturingProvider)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    db = moduleRef.get(DatabaseService);
    redis = moduleRef.get(RedisService);
    httpServer = app.getHttpServer() as SupertestTarget;

    // Verify PostgreSQL & Redis are genuinely reachable; fail loudly otherwise.
    await db.client.$queryRaw`SELECT 1`;
    if (redis.client.status === 'wait') {
      await redis.client.connect();
    }
    await redis.client.ping();

    await cleanupTestState();
  });

  afterEach(async () => {
    await cleanupTestState();
  });

  afterAll(async () => {
    if (db && redis) {
      await cleanupTestState();
    }
    if (app) {
      await app.close();
    }
  });

  it('normalizes 10-digit Indian phone, sets HttpOnly/CSRF cookies on verify, serves /auth/me, and rejects OTP replay', async () => {
    const reqRes = await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '9900000101', purpose: 'LOGIN_OR_REGISTER' });

    expect(reqRes.status).toBe(202);
    expect(sentOtps).toHaveLength(1);
    const challengePayload = sentOtps[0];
    expect(challengePayload?.phoneE164).toBe('+919900000101');

    // Outbox payload must be scrubbed after successful delivery.
    const outbox = await db.client.outboxEvent.findFirst({
      where: { aggregateId: challengePayload?.challengeId },
    });
    expect(outbox?.status).toBe('PROCESSED');
    expect(JSON.stringify(outbox?.payload)).not.toContain(challengePayload?.otp);

    // Resend cooldown enforced via Redis.
    const cooldownRes = await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '9900000101', purpose: 'LOGIN_OR_REGISTER' });
    expect(cooldownRes.status).toBe(429);

    // Verify OTP creates user & session cookies.
    const verifyRes = await request(httpServer).post('/api/v1/auth/otp/verify').send({
      phone: '9900000101',
      otp: challengePayload?.otp,
      purpose: 'LOGIN_OR_REGISTER',
      fullName: 'Ramesh Kirana',
      email: 'Ramesh@Example.COM',
    });

    expect(verifyRes.status).toBe(200);
    const verifyBody = verifyRes.body as ApiSuccessResponse<OtpVerifyResponse>;
    expect(verifyBody.data.user.phoneE164).toBe('+919900000101');
    expect(verifyBody.data.user.email).toBe('ramesh@example.com');

    const rawSetCookies = verifyRes.headers['set-cookie'];
    const cookies = extractCookies(rawSetCookies);
    expect(cookies['vs_access']).toBeTruthy();
    expect(cookies['vs_refresh']).toBeTruthy();
    expect(cookies['vs_csrf']).toBeTruthy();
    expect(JSON.stringify(rawSetCookies)).toContain('HttpOnly');

    // Protected /auth/me succeeds with cookie.
    const meRes = await request(httpServer)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(cookies));
    expect(meRes.status).toBe(200);
    const meBody = meRes.body as ApiSuccessResponse<AuthMeResponse>;
    expect(meBody.data.sessionId).toBe(verifyBody.data.sessionId);
    expect(meBody.data.memberships).toEqual([]);

    // OTP replay fails with 401.
    const replayRes = await request(httpServer).post('/api/v1/auth/otp/verify').send({
      phone: '9900000101',
      otp: challengePayload?.otp,
      purpose: 'LOGIN_OR_REGISTER',
    });
    expect(replayRes.status).toBe(401);
  });

  it('enforces case-insensitive partial unique email index in PostgreSQL', async () => {
    await db.client.user.create({
      data: {
        phoneE164: '+919900000102',
        email: 'owner@store.in',
        platformRole: 'CUSTOMER',
        status: 'ACTIVE',
      },
    });

    await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '+919900000103', purpose: 'LOGIN_OR_REGISTER' })
      .expect(202);

    const otp = sentOtps[0]?.otp;
    const conflictRes = await request(httpServer).post('/api/v1/auth/otp/verify').send({
      phone: '+919900000103',
      otp,
      purpose: 'LOGIN_OR_REGISTER',
      email: 'OWNER@STORE.IN',
    });

    expect(conflictRes.status).toBe(409);
    const errBody = conflictRes.body as ApiErrorResponse;
    expect(errBody.error.code).toBe(ErrorCode.CONFLICT);
  });

  it('persists wrong OTP attempt count across transactions and invalidates after max attempts', async () => {
    await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '+919900000104', purpose: 'LOGIN_OR_REGISTER' })
      .expect(202);

    const validOtp = sentOtps[0]?.otp ?? '';
    const wrongOtp = validOtp === '000000' ? '999999' : '000000';

    for (let i = 0; i < 5; i++) {
      const failRes = await request(httpServer)
        .post('/api/v1/auth/otp/verify')
        .send({ phone: '+919900000104', otp: wrongOtp, purpose: 'LOGIN_OR_REGISTER' });
      expect(failRes.status).toBe(401);
    }

    const challenge = await db.client.otpChallenge.findFirst({
      where: { phoneE164: '+919900000104' },
    });
    expect(challenge?.attemptCount).toBe(5);
    expect(challenge?.invalidatedAt).not.toBeNull();

    // Even the real OTP must now fail because the challenge is invalidated.
    const exhaustedRes = await request(httpServer)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+919900000104', otp: validOtp, purpose: 'LOGIN_OR_REGISTER' });
    expect(exhaustedRes.status).toBe(401);
  });

  it('handles concurrent refresh token race safely and revokes session as COMPROMISED on reuse', async () => {
    await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '+919900000105', purpose: 'LOGIN_OR_REGISTER' })
      .expect(202);

    const otp = sentOtps[0]?.otp;
    const verifyRes = await request(httpServer)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+919900000105', otp, purpose: 'LOGIN_OR_REGISTER' })
      .expect(200);

    const verifyBody = verifyRes.body as ApiSuccessResponse<OtpVerifyResponse>;
    const initialCookies = extractCookies(verifyRes.headers['set-cookie']);

    // Fire two concurrent refresh requests presenting the exact same generation-1 token.
    const [resA, resB] = await Promise.all([
      request(httpServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(initialCookies))
        .set('X-CSRF-Token', initialCookies['vs_csrf'] ?? ''),
      request(httpServer)
        .post('/api/v1/auth/refresh')
        .set('Cookie', buildCookieHeader(initialCookies))
        .set('X-CSRF-Token', initialCookies['vs_csrf'] ?? ''),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    // Session MUST be marked COMPROMISED in PostgreSQL due to concurrent token reuse.
    const session = await db.client.userSession.findUnique({
      where: { id: verifyBody.data.sessionId },
    });
    expect(session?.status).toBe('COMPROMISED');
    expect(session?.revokedReason).toBe('refresh_token_reuse_detected');

    // Even the access token and winner's rotated refresh token are now rejected.
    const winnerRes = resA.status === 200 ? resA : resB;
    const winnerCookies = extractCookies(winnerRes.headers['set-cookie']);

    await request(httpServer)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(winnerCookies))
      .expect(401);

    await request(httpServer)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(winnerCookies))
      .set('X-CSRF-Token', winnerCookies['vs_csrf'] ?? '')
      .expect(401);
  });

  it('enforces CSRF guard and revokes session cleanly on logout', async () => {
    await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '+919900000106', purpose: 'LOGIN_OR_REGISTER' })
      .expect(202);

    const otp = sentOtps[0]?.otp;
    const verifyRes = await request(httpServer)
      .post('/api/v1/auth/otp/verify')
      .send({ phone: '+919900000106', otp, purpose: 'LOGIN_OR_REGISTER' })
      .expect(200);

    const cookies = extractCookies(verifyRes.headers['set-cookie']);

    // Logout without CSRF token fails with 403.
    await request(httpServer)
      .post('/api/v1/auth/logout')
      .set('Cookie', buildCookieHeader(cookies))
      .expect(403);

    // Sequential refresh succeeds with CSRF token.
    const refreshRes = await request(httpServer)
      .post('/api/v1/auth/refresh')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', cookies['vs_csrf'] ?? '')
      .expect(200);

    const rotatedCookies = extractCookies(refreshRes.headers['set-cookie']);

    // Logout with valid CSRF token revokes session.
    await request(httpServer)
      .post('/api/v1/auth/logout')
      .set('Cookie', buildCookieHeader(rotatedCookies))
      .set('X-CSRF-Token', rotatedCookies['vs_csrf'] ?? '')
      .expect(200);

    await request(httpServer)
      .get('/api/v1/auth/me')
      .set('Cookie', buildCookieHeader(rotatedCookies))
      .expect(401);
  });

  it('records delivery failure + encrypted pending outbox without plaintext leak when SMS provider fails', async () => {
    shouldFailDelivery = true;

    await request(httpServer)
      .post('/api/v1/auth/otp/request')
      .send({ phone: '+919900000107', purpose: 'LOGIN_OR_REGISTER' })
      .expect(202);

    const challenge = await db.client.otpChallenge.findFirst({
      where: { phoneE164: '+919900000107' },
    });
    expect(challenge?.deliveryStatus).toBe('FAILED');
    expect(challenge?.deliveryAttempts).toBe(1);
    expect(challenge?.lastDeliveryError).toContain('Simulated SMS provider outage');

    const outbox = await db.client.outboxEvent.findFirst({
      where: { aggregateId: challenge?.id },
    });
    expect(outbox?.status).toBe('PENDING');
    expect((outbox?.payload as Record<string, unknown>)?.['encryptedOtp']).toBeTruthy();
  });
});
