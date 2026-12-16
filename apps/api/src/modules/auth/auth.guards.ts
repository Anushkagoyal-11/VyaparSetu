import crypto from 'node:crypto';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { type PlatformRole } from '@vyaparsetu/shared-types';
import { ErrorCode } from '@vyaparsetu/shared-types';
import { type Request } from 'express';
import { DatabaseService } from '../database/database.service';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  SessionTokensService,
} from './session-tokens.service';

export interface AuthenticatedUserContext {
  userId: string;
  sessionId: string;
  tokenVersion: number;
  platformRole: PlatformRole;
  phoneE164: string;
  email: string | null;
  fullName: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: Date;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthenticatedUserContext;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly sessionTokensService: SessionTokensService,
    private readonly databaseService: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const rawAccessToken = cookies?.[ACCESS_COOKIE_NAME];

    if (typeof rawAccessToken !== 'string' || rawAccessToken.length === 0) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Authentication required',
      });
    }

    const claims = this.sessionTokensService.verifyAccessToken(rawAccessToken);
    if (!claims) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid or expired authentication token',
      });
    }

    const session = await this.databaseService.client.userSession.findUnique({
      where: { id: claims.sid },
      select: {
        id: true,
        userId: true,
        status: true,
        expiresAt: true,
        user: {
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
        },
      },
    });

    const now = new Date();
    if (
      !session ||
      session.userId !== claims.sub ||
      session.status !== 'ACTIVE' ||
      session.expiresAt <= now ||
      session.user.tokenVersion !== claims.tv ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Session is invalid, expired, or revoked',
      });
    }

    request.auth = {
      userId: session.user.id,
      sessionId: session.id,
      tokenVersion: session.user.tokenVersion,
      platformRole: session.user.platformRole as PlatformRole,
      phoneE164: session.user.phoneE164,
      email: session.user.email,
      fullName: session.user.fullName,
      status: session.user.status,
      createdAt: session.user.createdAt,
    };

    return true;
  }
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    const cookieToken = cookies?.[CSRF_COOKIE_NAME];
    const headerValue = request.headers['x-csrf-token'];

    if (
      typeof cookieToken !== 'string' ||
      typeof headerValue !== 'string' ||
      cookieToken.length === 0 ||
      headerValue.length === 0
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Missing CSRF token',
      });
    }

    const cookieBuf = Buffer.from(cookieToken, 'utf8');
    const headerBuf = Buffer.from(headerValue, 'utf8');

    if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Invalid CSRF token',
      });
    }

    return true;
  }
}

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUserContext => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Authentication context missing',
      });
    }
    return request.auth;
  },
);
