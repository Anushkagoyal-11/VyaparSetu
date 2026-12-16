import crypto from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { type AppLogger } from '@vyaparsetu/logger';
import { ErrorCode } from '@vyaparsetu/shared-types';
import { APP_LOGGER } from '../core/core.module';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class RateLimitService {
  constructor(
    private readonly redisService: RedisService,
    @Inject(APP_LOGGER) private readonly logger: AppLogger,
  ) {}

  hashIdentifier(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex').slice(0, 24);
  }

  async enforceLimit(params: {
    bucket: string;
    identifier: string;
    maxRequests: number;
    windowSeconds: number;
    message?: string;
  }): Promise<void> {
    const key = `rl:${params.bucket}:${this.hashIdentifier(params.identifier)}`;
    let count: number;

    try {
      const client = this.redisService.client;
      if (client.status === 'wait') {
        await client.connect();
      }
      count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, params.windowSeconds);
      }
    } catch (error) {
      this.logger.error(
        { err: error instanceof Error ? error.message : String(error), bucket: params.bucket },
        'Rate limit Redis check failed; failing closed',
      );
      throw new HttpException(
        {
          code: ErrorCode.DEPENDENCY_UNAVAILABLE,
          message: 'Authentication rate limiter temporarily unavailable',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (count > params.maxRequests) {
      throw new HttpException(
        {
          code: ErrorCode.RATE_LIMITED,
          message: params.message ?? 'Too many requests. Please wait before trying again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async checkAndSetCooldown(params: {
    bucket: string;
    identifier: string;
    cooldownSeconds: number;
  }): Promise<void> {
    const key = `cd:${params.bucket}:${this.hashIdentifier(params.identifier)}`;
    let acquired: string | null;

    try {
      const client = this.redisService.client;
      if (client.status === 'wait') {
        await client.connect();
      }
      acquired = await client.set(key, '1', 'EX', params.cooldownSeconds, 'NX');
    } catch (error) {
      this.logger.error(
        { err: error instanceof Error ? error.message : String(error), bucket: params.bucket },
        'Cooldown Redis check failed; failing closed',
      );
      throw new HttpException(
        {
          code: ErrorCode.DEPENDENCY_UNAVAILABLE,
          message: 'Authentication service temporarily unavailable',
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (acquired !== 'OK') {
      throw new HttpException(
        {
          code: ErrorCode.RATE_LIMITED,
          message: `Please wait ${params.cooldownSeconds} seconds before requesting another OTP.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
