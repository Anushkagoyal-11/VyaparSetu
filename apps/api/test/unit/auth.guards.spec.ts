import { type ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { loadApiEnv } from '@vyaparsetu/config';
import { CsrfGuard, JwtAuthGuard } from '../../src/modules/auth/auth.guards';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  SessionTokensService,
} from '../../src/modules/auth/session-tokens.service';
import { type DatabaseService } from '../../src/modules/database/database.service';

function makeContext(req: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard & CsrfGuard', () => {
  const env = loadApiEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/vyaparsetu',
    REDIS_URL: 'redis://localhost:6379',
  });
  const sessionTokensService = new SessionTokensService(env);

  describe('JwtAuthGuard', () => {
    const findUnique = jest.fn();
    const databaseService = {
      client: { userSession: { findUnique } },
    } as unknown as DatabaseService;
    const guard = new JwtAuthGuard(sessionTokensService, databaseService);

    beforeEach(() => {
      findUnique.mockReset();
    });

    it('rejects requests without an access cookie', async () => {
      await expect(guard.canActivate(makeContext({ cookies: {} }))).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(findUnique).not.toHaveBeenCalled();
    });

    it('rejects stale tokenVersion when user global tokenVersion was bumped', async () => {
      const token = sessionTokensService.signAccessToken({
        sub: 'user-1',
        sid: 'sess-1',
        tv: 1,
      });

      findUnique.mockResolvedValue({
        id: 'sess-1',
        userId: 'user-1',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'user-1',
          phoneE164: '+919876543210',
          email: null,
          fullName: null,
          platformRole: 'CUSTOMER',
          status: 'ACTIVE',
          tokenVersion: 2,
          createdAt: new Date(),
        },
      });

      await expect(
        guard.canActivate(makeContext({ cookies: { [ACCESS_COOKIE_NAME]: token } })),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('rejects revoked or expired sessions', async () => {
      const token = sessionTokensService.signAccessToken({
        sub: 'user-1',
        sid: 'sess-1',
        tv: 1,
      });

      findUnique.mockResolvedValue({
        id: 'sess-1',
        userId: 'user-1',
        status: 'REVOKED',
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'user-1',
          phoneE164: '+919876543210',
          email: null,
          fullName: null,
          platformRole: 'CUSTOMER',
          status: 'ACTIVE',
          tokenVersion: 1,
          createdAt: new Date(),
        },
      });

      await expect(
        guard.canActivate(makeContext({ cookies: { [ACCESS_COOKIE_NAME]: token } })),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('attaches AuthenticatedUserContext on valid active session', async () => {
      const token = sessionTokensService.signAccessToken({
        sub: 'user-1',
        sid: 'sess-1',
        tv: 3,
      });

      findUnique.mockResolvedValue({
        id: 'sess-1',
        userId: 'user-1',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'user-1',
          phoneE164: '+919876543210',
          email: 'owner@example.com',
          fullName: 'Ramesh Kirana',
          platformRole: 'CUSTOMER',
          status: 'ACTIVE',
          tokenVersion: 3,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      });

      const req: Record<string, unknown> = { cookies: { [ACCESS_COOKIE_NAME]: token } };
      await expect(guard.canActivate(makeContext(req))).resolves.toBe(true);
      expect(req['auth']).toMatchObject({
        userId: 'user-1',
        sessionId: 'sess-1',
        tokenVersion: 3,
        phoneE164: '+919876543210',
      });
    });
  });

  describe('CsrfGuard', () => {
    const csrfGuard = new CsrfGuard();

    it('rejects missing or mismatched CSRF cookie/header pairs', () => {
      expect(() => csrfGuard.canActivate(makeContext({ cookies: {}, headers: {} }))).toThrow(
        ForbiddenException,
      );

      expect(() =>
        csrfGuard.canActivate(
          makeContext({
            cookies: { [CSRF_COOKIE_NAME]: 'token-a' },
            headers: { 'x-csrf-token': 'token-b' },
          }),
        ),
      ).toThrow(ForbiddenException);
    });

    it('permits matching double-submit CSRF tokens', () => {
      expect(
        csrfGuard.canActivate(
          makeContext({
            cookies: { [CSRF_COOKIE_NAME]: 'matching-csrf-token-123' },
            headers: { 'x-csrf-token': 'matching-csrf-token-123' },
          }),
        ),
      ).toBe(true);
    });
  });
});
