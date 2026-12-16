import { Prisma, PrismaClient } from '@prisma/client';

export * from '@prisma/client';

export interface CreatePrismaClientOptions {
  datasourceUrl?: string;
  logQueries?: boolean;
}

export function createPrismaClient(options: CreatePrismaClientOptions = {}): PrismaClient {
  return new PrismaClient({
    ...(options.datasourceUrl ? { datasourceUrl: options.datasourceUrl } : {}),
    log: options.logQueries ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

export interface DatabaseHealthResult {
  status: 'up' | 'down';
  latencyMs: number;
  message?: string;
}

export async function checkDatabaseHealth(
  client: Pick<PrismaClient, '$queryRaw'>,
): Promise<DatabaseHealthResult> {
  const startedAt = Date.now();
  try {
    await client.$queryRaw(Prisma.sql`SELECT 1`);
    return {
      status: 'up',
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : 'Database connectivity check failed',
    };
  }
}

export async function runInTransaction<T>(
  client: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: {
    maxWait?: number;
    timeout?: number;
    isolationLevel?: Prisma.TransactionIsolationLevel;
  },
): Promise<T> {
  return client.$transaction(fn, options);
}
