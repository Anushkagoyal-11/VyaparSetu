import { EnvValidationError, loadApiEnv, loadWorkerEnv, parseCorsOrigins } from '../src';

describe('@vyaparsetu/config', () => {
  it('loads valid API environment configuration with dev/test defaults', () => {
    const env = loadApiEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/vyaparsetu',
      REDIS_URL: 'redis://localhost:6379',
    });

    expect(env.API_PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.LOG_PRETTY).toBe(false);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(parseCorsOrigins('http://localhost:3000, https://app.vyaparsetu.in')).toEqual([
      'http://localhost:3000',
      'https://app.vyaparsetu.in',
    ]);
  });

  it('requires explicit auth and OTP secrets in production', () => {
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/vyaparsetu',
        REDIS_URL: 'redis://localhost:6379',
      }),
    ).toThrow(EnvValidationError);
  });

  it('throws EnvValidationError when required URLs are missing', () => {
    expect(() =>
      loadWorkerEnv({
        NODE_ENV: 'production',
      }),
    ).toThrow(EnvValidationError);
  });
});
