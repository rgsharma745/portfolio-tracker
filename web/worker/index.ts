// Cloudflare Worker entry. Only /api/* reaches `fetch` (wrangler.jsonc `run_worker_first`):
// /api/jobs/* runs a job now (worker/jobs.ts), /api/kite/* syncs Zerodha holdings (worker/kite.ts),
// /api/cams/* starts a CAMS statement sync (worker/cams.ts), /api/indmoney/* reads INDmoney US
// holdings and cash for a comparison (worker/indmoney.ts);
// every other path is served straight from the static assets, as before. `scheduled` runs on
// the Cron Triggers in wrangler.jsonc and starts the jobs on time (worker/schedule.ts).
import { CamsEnv, handleCams } from './cams';
import { IndmoneyEnv, handleIndmoney } from './indmoney';
import { JobsEnv, handleJobs } from './jobs';
import { KiteEnv, handleKite } from './kite';
import { handleScheduled } from './schedule';

interface Env extends JobsEnv, KiteEnv, CamsEnv, IndmoneyEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** The parts of Cloudflare's ScheduledController and ExecutionContext used here. */
interface ScheduledController {
  readonly cron: string;
}
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/jobs/')) return handleJobs(request, env);
    if (pathname.startsWith('/api/kite/')) return handleKite(request, env);
    if (pathname.startsWith('/api/cams/')) return handleCams(request, env);
    if (pathname.startsWith('/api/indmoney/')) return handleIndmoney(request, env);
    if (pathname.startsWith('/api/')) {
      return new Response('Not found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return env.ASSETS.fetch(request);
  },

  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(handleScheduled(controller.cron, env));
  },
};
