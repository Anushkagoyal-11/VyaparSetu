import { checkDatabaseHealth } from '../src';

describe('@vyaparsetu/database unit (mocked PrismaClient)', () => {
  it('returns up when SELECT 1 succeeds', async () => {
    const mockClient = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    };

    const result = await checkDatabaseHealth(mockClient);
    expect(result.status).toBe('up');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(mockClient.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns down with message when SELECT 1 fails', async () => {
    const mockClient = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('Connection refused')),
    };

    const result = await checkDatabaseHealth(mockClient);
    expect(result.status).toBe('down');
    expect(result.message).toBe('Connection refused');
  });
});
