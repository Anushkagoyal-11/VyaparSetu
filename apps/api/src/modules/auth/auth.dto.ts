import {
  emailSchema,
  fullNameSchema,
  otpCodeSchema,
  otpPurposeSchema,
  phoneE164Schema,
} from '@vyaparsetu/validation';
import { z } from 'zod';

export const requestOtpDtoSchema = z.object({
  phone: phoneE164Schema,
  purpose: otpPurposeSchema.default('LOGIN_OR_REGISTER'),
});

export type RequestOtpDto = z.infer<typeof requestOtpDtoSchema>;

export const verifyOtpDtoSchema = z.object({
  phone: phoneE164Schema,
  otp: otpCodeSchema,
  purpose: otpPurposeSchema.default('LOGIN_OR_REGISTER'),
  fullName: fullNameSchema.optional(),
  email: emailSchema.optional(),
});

export type VerifyOtpDto = z.infer<typeof verifyOtpDtoSchema>;
