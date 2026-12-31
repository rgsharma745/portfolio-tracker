// /api/cams/*: request a CAMS statement for Mutual Funds (docs/ARCHITECTURE.md, "CAMS").
// POST /api/cams/sync      -> queues a statement request for the chosen runner: `github` starts
//                             the cams.yml workflow, `server` leaves it to the owner's cron job
// POST /api/cams/await     -> only looks for the email of a statement the owner requests by hand
// POST /api/cams/check     -> looks for an awaited email again, without a new CAMS request
// Each request names a portfolio, whose CAMS connection (Settings › Connections) is used. The
// owner's Supabase token calls the queue functions, which check ownership and the connection, and
// hold the time limits (30 minutes between requests, 15 before another check). CAMS emails and
// passwords are never here: only the job reads them. Logs carry status codes only, never tokens or
// bodies.
import { bearer, error, json } from './http';
import { Fetch, JobsEnv, dispatchWorkflow, retryAfterSeconds } from './jobs';
import { OwnerApi, callOwnerApi, checkSession, portfolioId, readBody } from './session';

export type CamsEnv = JobsEnv;

export type CamsResult =
  | { status: 'started'; nextAllowedAt: string }
  | { status: 'cooldown'; nextAllowedAt: string }
  | { status: 'error'; message: string; nextAllowedAt?: string };

interface Claim {
  claimed: boolean;
  next_allowed_at: string;
  /** check_cams_sync only: where the awaited statement was requested. */
  runner?: string;
}

const WORKFLOW = 'cams.yml';
const RUNNERS: ReadonlySet<unknown> = new Set(['github', 'server']);
const ROUTE = /^\/api\/cams\/(sync|await|check)\/?$/;
/** The queue function behind each route. */
const FUNCTIONS: Readonly<Record<string, string>> = {
  sync: 'request_cams_sync',
  await: 'await_cams_statement',
  check: 'check_cams_sync',
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOT_SET_UP = 'CAMS sync is not set up';
const CLAIM_FAILED = 'Could not queue the CAMS sync';
/** Messages from the queue functions (migration 0058) that the owner can act on. */
const QUEUE_MESSAGES = new Set([
  'Choose an active portfolio',
  'Choose a start date up to today',
  'Choose an end date between the start date and today',
  'Add a CAMS connection for this portfolio in Settings › Connections',
  'No CAMS statement is awaited for this portfolio',
]);

export async function handleCams(
  request: Request,
  env: CamsEnv,
  doFetch: Fetch = fetch,
): Promise<Response> {
  const match = ROUTE.exec(new URL(request.url).pathname);
  if (!match) return error(404, 'Not found');
  const route = match[1];
  if (request.method !== 'POST') return error(405, 'Use POST', { Allow: 'POST' });

  const token = bearer(request);
  if (!token) return error(401, 'Sign in again');
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('cams: worker variables are not set');
    return error(503, NOT_SET_UP);
  }
  const session = await checkSession('cams', SUPABASE_URL, SUPABASE_ANON_KEY, token, doFetch);
  if (session) return session;

  const args = claimArgs(route, await readBody(request), env);
  if (args instanceof Response) return args;
  const api: OwnerApi = {
    area: 'cams',
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    token,
    doFetch,
  };
  const claim = await claimSync(api, FUNCTIONS[route], args);
  if (claim instanceof Response) return claim;
  const nextAllowedAt = claim.next_allowed_at;
  if (!claim.claimed) {
    return json(429, { status: 'cooldown', nextAllowedAt } satisfies CamsResult, {
      'Retry-After': String(retryAfterSeconds(nextAllowedAt)),
    });
  }

  // An awaited email is looked for where its statement was requested.
  const onServer = (args['p_runner'] ?? claim.runner) === 'server';
  const failed = onServer ? null : await startWorkflow(env, nextAllowedAt, doFetch);
  if (failed) return failed;
  return json(202, { status: 'started', nextAllowedAt } satisfies CamsResult);
}

/** The queue function's arguments, or the response to send when the request is not valid. */
function claimArgs(
  route: string,
  body: Record<string, unknown> | null,
  env: CamsEnv,
): Record<string, string> | Response {
  const portfolio = portfolioId(body);
  if (!portfolio) return error(400, 'Choose an active portfolio');
  if (route === 'check') return { p_portfolio: portfolio };
  const from = body?.['from_date'];
  const to = body?.['to_date'];
  if (typeof from !== 'string' || !ISO_DATE.test(from)) {
    return error(400, 'Choose a start date up to today');
  }
  if (route === 'await' && (typeof to !== 'string' || !ISO_DATE.test(to))) {
    return error(400, 'Choose an end date between the start date and today');
  }
  // A page loaded before the choice existed does not send it.
  const runner = body?.['runner'] ?? 'github';
  if (typeof runner !== 'string' || !RUNNERS.has(runner)) {
    return error(400, 'Choose where to run the sync');
  }
  // Checked before the claim, so a missing setting does not use up the slot.
  if (runner === 'github' && (!env.GITHUB_REPO || !env.GITHUB_TOKEN)) {
    return error(503, NOT_SET_UP);
  }
  return {
    p_portfolio: portfolio,
    p_runner: runner,
    p_from_date: from,
    ...(route === 'await' ? { p_to_date: String(to) } : {}),
  };
}

/** Starts the GitHub job; returns the response to send when it did not start. */
async function startWorkflow(
  { GITHUB_REPO, GITHUB_TOKEN }: CamsEnv,
  nextAllowedAt: string,
  doFetch: Fetch,
): Promise<Response | null> {
  if (!GITHUB_REPO || !GITHUB_TOKEN) return error(503, NOT_SET_UP);
  const { ok } = await dispatchWorkflow(GITHUB_REPO, GITHUB_TOKEN, WORKFLOW, doFetch);
  if (ok) return null;
  return json(502, {
    status: 'error',
    message: 'Could not confirm that GitHub started the sync.',
    nextAllowedAt,
  } satisfies CamsResult);
}

/** The claim, or the response to send when the queue function refused or failed. */
async function claimSync(
  api: OwnerApi,
  fn: string,
  args: Record<string, string>,
): Promise<Claim | Response> {
  try {
    const resp = await callOwnerApi(api, `rpc/${fn}`, args);
    if (resp.ok) {
      const rows = (await resp.json()) as Claim[];
      return rows[0] ?? error(502, CLAIM_FAILED);
    }
    const message = await queueMessage(resp);
    if (message) return error(400, message);
    if (resp.status === 401 || resp.status === 403) return error(401, 'Sign in again');
    console.error(`cams: claim failed with ${resp.status}`);
  } catch {
    console.error('cams: claim request failed');
  }
  return error(502, CLAIM_FAILED);
}

async function queueMessage(resp: Response): Promise<string | null> {
  try {
    const { message } = (await resp.json()) as { message?: unknown };
    return typeof message === 'string' && QUEUE_MESSAGES.has(message) ? message : null;
  } catch {
    return null;
  }
}
