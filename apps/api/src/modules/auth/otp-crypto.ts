import crypto from 'node:crypto';

export interface EncryptedOtpEnvelope {
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ct: string;
}

export function generateOtpCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function generateSalt(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function hashOtp(pepper: string, salt: string, otp: string): string {
  return crypto.createHmac('sha256', pepper).update(`${salt}:${otp}`).digest('hex');
}

export function verifyOtpHash(
  pepper: string,
  salt: string,
  candidateOtp: string,
  expectedHash: string,
): boolean {
  const actualHash = hashOtp(pepper, salt, candidateOtp);
  const actualBuf = Buffer.from(actualHash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function maskPhoneE164(phoneE164: string): string {
  if (phoneE164.length <= 4) {
    return '****';
  }
  return `${phoneE164.slice(0, 3)}****${phoneE164.slice(-4)}`;
}

export function encryptOtpForOutbox(hexKey: string, otp: string): EncryptedOtpEnvelope {
  const key = Buffer.from(hexKey, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ct: encrypted.toString('hex'),
  };
}

export function decryptOtpFromOutbox(hexKey: string, envelope: EncryptedOtpEnvelope): string {
  const key = Buffer.from(hexKey, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(envelope.ct, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
