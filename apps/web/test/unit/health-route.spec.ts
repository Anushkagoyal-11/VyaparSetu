import { GET } from '@/app/api/health/route';

describe('Web /api/health route', () => {
  it('returns 200 with service status even when upstream API is unreachable', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));

    const response = await GET();
    const body = (await response.json()) as {
      status: string;
      service: string;
      upstreamApi: string;
    };

    expect(response.status).toBe(200);
    expect(body.status).toBe('up');
    expect(body.service).toBe('vyaparsetu-web');
    expect(body.upstreamApi).toBe('unreachable');

    fetchSpy.mockRestore();
  });
});
