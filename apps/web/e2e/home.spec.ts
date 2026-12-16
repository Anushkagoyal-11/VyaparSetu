import { expect, test } from '@playwright/test';

test('renders VyaparSetu foundation home page and exposes health endpoint', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Neighbourhood Commerce Operating System/i }),
  ).toBeVisible();
  await expect(page.getByText('Release 0 — Engineering Foundation')).toBeVisible();

  const healthRes = await request.get('/api/health');
  expect(healthRes.status()).toBe(200);
  const body = (await healthRes.json()) as { status: string; service: string };
  expect(body.status).toBe('up');
  expect(body.service).toBe('vyaparsetu-web');
});
