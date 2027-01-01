import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

describe('worker entry', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('routes /api/jobs/* and /api/cams/*, 404s unknown /api/*, and falls back to ASSETS', async () => {
    const assetsFetch = vi.fn(() => Promise.resolve(new Response('asset')));
    const env = {
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      GITHUB_TOKEN: '',
      ASSETS: { fetch: assetsFetch },
    };

    const jobRes = await worker.fetch(new Request('https://example.com/api/jobs/fetch_nav'), env);
    expect(jobRes.status).toBe(405);

    const camsRes = await worker.fetch(new Request('https://example.com/api/cams/sync'), env);
    expect(camsRes.status).toBe(405);

    const indmoney = new Request('https://example.com/api/indmoney/profile');
    expect((await worker.fetch(indmoney, env)).status).toBe(405);

    const api404 = await worker.fetch(new Request('https://example.com/api/unknown'), env);
    expect(api404.status).toBe(404);
    expect(api404.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(api404.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');

    const assetRes = await worker.fetch(new Request('https://example.com/overview'), env);
    expect(await assetRes.text()).toBe('asset');
    expect(assetsFetch).toHaveBeenCalledTimes(1);
  });

  it('forwards scheduled events to ctx.waitUntil', async () => {
    const promises: Promise<unknown>[] = [];
    const waitUntil = vi.fn((p: Promise<unknown>) => {
      promises.push(p.catch(() => undefined));
    });
    const env = {
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      GITHUB_TOKEN: '',
      ASSETS: { fetch: vi.fn() },
    };
    worker.scheduled({ cron: 'unknown' }, env, { waitUntil });
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await Promise.all(promises);
  });
});
