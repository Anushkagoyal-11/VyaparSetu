import { EnvValidationError, loadApiEnv, loadWorkerEnv, parseCorsOrigins } from '../src';

describe('@vyaparsetu/config', () => {
  it('loads valid API environment configuration with defaults', () => {
    const env = loadApiEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/vyaparsetu',
      REDIS_URL: 'redis://localhost:6379',
    });

    expect(env.API_PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.LOG_PRETTY).toBe(false);
    expect(parseCorsOrigins('http://localhost:3000, https://app.vyaparsetu.in')).toEqual([
      'http://localhost:3000',
      'https://app.vyaparsetu.in',
    ]);
  });

  it('throws EnvValidationError when required URLs are missing', () => {
    expect(() =>
      loadWorkerEnv({
        NODE_ENV: 'production',
      }),
    ).toThrow(EnvValidationError);
  });
});
