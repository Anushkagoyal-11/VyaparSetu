import {
  decryptOtpFromOutbox,
  encryptOtpForOutbox,
  generateOtpCode,
  generateSalt,
  hashOtp,
  maskPhoneE164,
  verifyOtpHash,
} from '../../src/modules/auth/otp-crypto';

describe('otp-crypto', () => {
  const secret = 'test-otp-hmac-secret-at-least-32-chars-long';
  const encKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('generates 6-digit numeric OTPs and unique hex salts', () => {
    const otp = generateOtpCode();
    const saltA = generateSalt();
    const saltB = generateSalt();

    expect(otp).toMatch(/^\d{6}$/);
    expect(Number(otp)).toBeGreaterThanOrEqual(100000);
    expect(saltA).toMatch(/^[0-9a-f]{32}$/);
    expect(saltA).not.toBe(saltB);
  });

  it('hashes and verifies OTPs with constant-time comparison', () => {
    const salt = generateSalt();
    const hash = hashOtp(secret, salt, '482913');

    expect(verifyOtpHash(secret, salt, '482913', hash)).toBe(true);
    expect(verifyOtpHash(secret, salt, '482914', hash)).toBe(false);
    expect(verifyOtpHash('different-secret-32-chars-minimum-1234', salt, '482913', hash)).toBe(
      false,
    );
    expect(verifyOtpHash(secret, salt, '482913', 'abcd')).toBe(false);
  });

  it('masks E.164 phone numbers without leaking middle digits', () => {
    expect(maskPhoneE164('+919876543210')).toBe('+91****3210');
    expect(maskPhoneE164('123')).toBe('****');
  });

  it('encrypts and decrypts outbox OTP envelopes with AES-256-GCM', () => {
    const envelope = encryptOtpForOutbox(encKey, '654321');
    expect(envelope.alg).toBe('aes-256-gcm');
    expect(envelope.ct).not.toContain('654321');
    expect(decryptOtpFromOutbox(encKey, envelope)).toBe('654321');
  });
});
