import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type AppLogger } from '@vyaparsetu/logger';
import { APP_LOGGER } from '../core/core.module';
import { maskPhoneE164 } from './otp-crypto';

export const OTP_DELIVERY_PROVIDER = Symbol('OTP_DELIVERY_PROVIDER');

export interface OtpDispatchPayload {
  phoneE164: string;
  otp: string;
  challengeId: string;
  expiresAt: Date;
}

export interface OtpDispatchResult {
  providerMessageId: string;
}

export interface OtpDeliveryProvider {
  sendOtp(payload: OtpDispatchPayload): Promise<OtpDispatchResult>;
}

/**
 * Non-production development provider: simulates dispatch without logging plaintext OTP values
 * and never claims real SMS delivery.
 */
@Injectable()
export class DevConsoleOtpDeliveryProvider implements OtpDeliveryProvider {
  constructor(@Inject(APP_LOGGER) private readonly logger: AppLogger) {}

  sendOtp(payload: OtpDispatchPayload): Promise<OtpDispatchResult> {
    const providerMessageId = `dev-sim-${crypto.randomUUID()}`;
    this.logger.info(
      {
        challengeId: payload.challengeId,
        maskedPhone: maskPhoneE164(payload.phoneE164),
        providerMessageId,
        simulated: true,
      },
      'Simulated OTP dispatch (non-production stub; no SMS sent)',
    );
    return Promise.resolve({ providerMessageId });
  }
}

/**
 * Fail-closed production placeholder until an external SMS/WhatsApp gateway adapter is wired.
 * Never pretends an SMS was delivered when no real provider is configured.
 */
@Injectable()
export class UnconfiguredOtpDeliveryProvider implements OtpDeliveryProvider {
  sendOtp(): Promise<OtpDispatchResult> {
    return Promise.reject(
      new Error('No production SMS/WhatsApp OTP delivery provider is configured'),
    );
  }
}
