import { loadWebEnv } from '@vyaparsetu/config';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const env = loadWebEnv();
  let upstreamApi: 'up' | 'unreachable' = 'unreachable';

  try {
    const response = await fetch(`${env.INTERNAL_API_URL}/health/live`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      upstreamApi = 'up';
    }
  } catch {
    upstreamApi = 'unreachable';
  }

  return NextResponse.json(
    {
      status: 'up',
      service: 'vyaparsetu-web',
      environment: env.NODE_ENV,
      upstreamApi,
      timestamp: new Date().toISOString(),
    },
    { status: 200 },
  );
}
