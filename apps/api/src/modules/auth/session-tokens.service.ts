import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import { type CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { APP_ENV } from '../core/core.module';

export const ACCESS_COOKIE_NAME = 'vs_access';
export const REFRESH_COOKIE_NAME = 'vs_refresh';
export const CSRF_COOKIE_NAME = 'vs_csrf';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  tv: number;
}

@Injectable()
export class SessionTokensService {
  constructor(@Inject(APP_ENV) private readonly env: ApiEnv) {}

  signAccessToken(claims: AccessTokenClaims): string {
    return jwt.sign(claims, this.env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
    });
  }

  verifyAccessToken(token: string): AccessTokenClaims | null {
    try {
      const decoded = jwt.verify(token, this.env.JWT_ACCESS_SECRET, {
        algorithms: ['HS256'],
      }) as unknown;
      if (typeof decoded !== 'object' || decoded === null) {
        return null;
      }
      const claims = decoded as Record<string, unknown>;
      const sub = claims['sub'];
      const sid = claims['sid'];
      const tv = claims['tv'];
      if (typeof sub !== 'string' || typeof sid !== 'string' || typeof tv !== 'number') {
        return null;
      }
      return { sub, sid, tv };
    } catch {
      return null;
    }
  }

  generateOpaqueToken(): string {
    return crypto.randomBytes(32).toString('base64url');
  }

  hashOpaqueToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  getAccessCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: this.env.COOKIE_SAMESITE,
      path: '/api',
      maxAge: this.env.JWT_ACCESS_TTL_SECONDS * 1000,
      ...(this.env.COOKIE_DOMAIN ? { domain: this.env.COOKIE_DOMAIN } : {}),
    };
  }

  getRefreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: this.env.COOKIE_SAMESITE,
      path: '/api/v1/auth',
      maxAge: this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      ...(this.env.COOKIE_DOMAIN ? { domain: this.env.COOKIE_DOMAIN } : {}),
    };
  }

  getCsrfCookieOptions(): CookieOptions {
    return {
      httpOnly: false,
      secure: this.env.COOKIE_SECURE,
      sameSite: this.env.COOKIE_SAMESITE,
      path: '/',
      maxAge: this.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
      ...(this.env.COOKIE_DOMAIN ? { domain: this.env.COOKIE_DOMAIN } : {}),
    };
  }

  getClearCookieOptions(path: string): CookieOptions {
    return {
      httpOnly: path !== '/',
      secure: this.env.COOKIE_SECURE,
      sameSite: this.env.COOKIE_SAMESITE,
      path,
      ...(this.env.COOKIE_DOMAIN ? { domain: this.env.COOKIE_DOMAIN } : {}),
    };
  }
}
