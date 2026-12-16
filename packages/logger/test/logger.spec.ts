import { PassThrough } from 'node:stream';
import { createLogger, runWithCorrelationContext } from '../src';

describe('@vyaparsetu/logger', () => {
  it('attaches correlation context and redacts sensitive fields', () => {
    const stream = new PassThrough();
    const chunks: string[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));

    const logger = createLogger({
      service: 'test-service',
      level: 'info',
      destination: stream,
    });

    runWithCorrelationContext({ correlationId: 'req-123', merchantId: 'merch-1' }, () => {
      logger.info({ otp: '123456', token: 'secret-jwt', action: 'verify' }, 'OTP checked');
    });

    const parsed = JSON.parse(chunks.join('').trim()) as Record<string, unknown>;
    expect(parsed['service']).toBe('test-service');
    expect(parsed['correlationId']).toBe('req-123');
    expect(parsed['merchantId']).toBe('merch-1');
    expect(parsed['otp']).toBe('[REDACTED]');
    expect(parsed['token']).toBe('[REDACTED]');
    expect(parsed['action']).toBe('verify');
  });
});
