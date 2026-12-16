import { Inject, Module } from '@nestjs/common';
import { type ApiEnv } from '@vyaparsetu/config';
import { type AppLogger } from '@vyaparsetu/logger';
import { APP_ENV, APP_LOGGER } from '../core/core.module';
import { AuthController } from './auth.controller';
import { CsrfGuard, JwtAuthGuard } from './auth.guards';
import { AuthService } from './auth.service';
import {
  DevConsoleOtpDeliveryProvider,
  OTP_DELIVERY_PROVIDER,
  type OtpDeliveryProvider,
  UnconfiguredOtpDeliveryProvider,
} from './otp-delivery.provider';
import { RateLimitService } from './rate-limit.service';
import { SessionTokensService } from './session-tokens.service';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionTokensService,
    RateLimitService,
    JwtAuthGuard,
    CsrfGuard,
    DevConsoleOtpDeliveryProvider,
    UnconfiguredOtpDeliveryProvider,
    {
      provide: OTP_DELIVERY_PROVIDER,
      inject: [APP_ENV, APP_LOGGER, DevConsoleOtpDeliveryProvider, UnconfiguredOtpDeliveryProvider],
      useFactory: (
        env: ApiEnv,
        logger: AppLogger,
        devProvider: DevConsoleOtpDeliveryProvider,
        unconfiguredProvider: UnconfiguredOtpDeliveryProvider,
      ): OtpDeliveryProvider => {
        if (env.OTP_DELIVERY_PROVIDER === 'dev_console' && env.NODE_ENV !== 'production') {
          return devProvider;
        }
        if (env.OTP_DELIVERY_PROVIDER === 'dev_console' && env.NODE_ENV === 'production') {
          logger.error('dev_console OTP provider is disallowed in production; failing closed');
        }
        return unconfiguredProvider;
      },
    },
  ],
  exports: [AuthService, SessionTokensService, JwtAuthGuard, CsrfGuard],
})
export class AuthModule {
  constructor(@Inject(APP_LOGGER) _logger: AppLogger) {}
}
