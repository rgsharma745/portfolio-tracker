// /api/kite/*: sync Indian stock holdings from Zerodha Kite Connect (docs/ARCHITECTURE.md, "Kite").
// POST /api/kite/login     -> { url, state }: the Zerodha login page for a portfolio's account
// POST /api/kite/holdings  -> { holdings }: exchanges the one-time request_token, reads the
//                             holdings, then invalidates the access token straight away
// Both routes need the owner's Supabase session (checked against Supabase Auth). The portfolio's
// API key comes from Settings › Connections, read with that session. Its API secret stays in
// Supabase Vault: the database returns only the checksum Kite asks for. Nothing is stored; logs
// carry status codes only, never tokens or bodies. Writes still happen in the browser, under RLS.
import { bearer, error, json } from './http';
import { OwnerApi, callOwnerApi, checkSession, portfolioId, readBody } from './session';

export interface KiteEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

/** A holding as returned to the page: only what the import needs. */
export interface KiteHolding {
  tradingsymbol: string;
  exchange: string;
  isin: string;
  quantity: number;
  t1_quantity: number;
  average_price: number;
}

export type Fetch = typeof fetch;

export const KITE_API = 'https://api.kite.trade';
export const KITE_LOGIN = 'https://kite.zerodha.com/connect/login';
const TIMEOUT_MS = 10_000;
const USER_AGENT = 'portfolio-tracker-jobs/1.0';
const ROUTE = /^\/api\/kite\/(login|holdings)\/?$/;
const REQUEST_TOKEN = /^[A-Za-z0-9]{1,64}$/;

export async function handleKite(
  request: Request,
  env: KiteEnv,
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
    console.error('kite: worker variables are not set');
    return error(503, 'Kite sync is not set up');
  }
  const session = await checkSession('kite', SUPABASE_URL, SUPABASE_ANON_KEY, token, doFetch);
  if (session) return session;

  const body = await readBody(request);
  const portfolio = portfolioId(body);
  if (!portfolio) return error(400, 'Choose a portfolio');
  const sent = body?.['request_token'];
  const requestToken = typeof sent === 'string' && REQUEST_TOKEN.test(sent) ? sent : null;
  if (route === 'holdings' && !requestToken) {
    return error(400, 'The Zerodha login did not return a valid token. Sync again.');
  }

  const api: OwnerApi = {
    area: 'kite',
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    token,
    doFetch,
  };
  const apiKey = await savedApiKey(api, portfolio);
  if (apiKey instanceof Response) return apiKey;
  if (route === 'login' || !requestToken) return login(apiKey);
  const checksum = await sessionChecksum(api, portfolio, requestToken);
  if (checksum instanceof Response) return checksum;
  return holdings(apiKey, requestToken, checksum, doFetch);
}

/** The API key of the portfolio's Zerodha account, or the response to send without one. */
async function savedApiKey(api: OwnerApi, portfolio: string): Promise<string | Response> {
  try {
    const resp = await callOwnerApi(
      api,
      `kite_accounts?select=api_key&portfolio_id=eq.${portfolio}`,
    );
    if (resp.ok) {
      const rows = (await resp.json()) as { api_key: string }[];
      return (
        rows[0]?.api_key ??
        error(400, 'Add a Zerodha account for this portfolio in Settings › Connections')
      );
    }
    console.error(`kite: reading the connection failed with ${resp.status}`);
  } catch {
    console.error('kite: reading the connection failed');
  }
  return error(502, 'Could not read the Zerodha connection. Try again.');
}

function login(apiKey: string): Response {
  const state = randomHex(16);
  const url = new URL(KITE_LOGIN);
  url.searchParams.set('v', '3');
  url.searchParams.set('api_key', apiKey);
  // Kite appends redirect_params to the redirect URL, so the callback can match its login.
  url.searchParams.set('redirect_params', new URLSearchParams({ state }).toString());
  return json(200, { url: url.toString(), state });
}

/** The session checksum, signed by the database, which alone holds the API secret. */
async function sessionChecksum(
  api: OwnerApi,
  portfolio: string,
  requestToken: string,
): Promise<string | Response> {
  try {
    const resp = await callOwnerApi(api, 'rpc/kite_session_checksum', {
      p_portfolio: portfolio,
      p_request_token: requestToken,
    });
    const checksum: unknown = resp.ok ? await resp.json() : null;
    if (typeof checksum === 'string') return checksum;
    console.error(`kite: signing failed with ${resp.status}`);
  } catch {
    console.error('kite: signing request failed');
  }
  return error(502, 'Could not sign in to Zerodha. Try again later.');
}

async function holdings(
  apiKey: string,
  requestToken: string,
  checksum: string,
  doFetch: Fetch,
): Promise<Response> {
  const session = await kiteCall(doFetch, '/session/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      api_key: apiKey,
      request_token: requestToken,
      checksum,
    }).toString(),
  });
  if (!session.ok) return kiteError(session, 'session');
  const accessToken = (session.data as { access_token?: unknown } | null)?.access_token;
  if (typeof accessToken !== 'string' || !accessToken) {
    console.error('kite: session response had no access token');
    return error(502, 'Zerodha did not return a session');
  }

  const auth = { Authorization: `token ${apiKey}:${accessToken}` };
  try {
    const result = await kiteCall(doFetch, '/portfolio/holdings', { headers: auth });
    if (!result.ok) return kiteError(result, 'holdings');
    if (!Array.isArray(result.data)) {
      console.error('kite: holdings response was not a list');
      return error(502, 'Zerodha returned holdings in an unexpected format');
    }
    return json(200, { holdings: result.data.flatMap(normalizeHolding) });
  } finally {
    await invalidate(doFetch, apiKey, accessToken, auth);
  }
}

/** Ends the Kite session at once, so the access token is never usable after this request. */
async function invalidate(
  doFetch: Fetch,
  apiKey: string,
  accessToken: string,
  auth: Record<string, string>,
): Promise<void> {
  const query = new URLSearchParams({ api_key: apiKey, access_token: accessToken });
  const result = await kiteCall(doFetch, `/session/token?${query.toString()}`, {
    method: 'DELETE',
    headers: auth,
  });
  if (!result.ok) console.error(`kite: logout failed with ${result.status}`);
}

/** Keeps the fields the import needs; drops a row that is not a well-formed holding. */
export function normalizeHolding(row: unknown): KiteHolding[] {
  if (typeof row !== 'object' || row === null) return [];
  const r = row as Record<string, unknown>;
  const quantity = finite(r['quantity']);
  const average = finite(r['average_price']);
  if (typeof r['tradingsymbol'] !== 'string' || quantity === null || average === null) return [];
  return [
    {
      tradingsymbol: r['tradingsymbol'],
      exchange: typeof r['exchange'] === 'string' ? r['exchange'] : '',
      isin: typeof r['isin'] === 'string' ? r['isin'] : '',
      quantity,
      t1_quantity: finite(r['t1_quantity']) ?? 0,
      average_price: average,
    },
  ];
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

interface KiteBody {
  status?: unknown;
  data?: unknown;
  error_type?: unknown;
}

interface KiteResult {
  ok: boolean;
  status: number;
  errorType?: string;
  data?: unknown;
}

async function kiteCall(doFetch: Fetch, path: string, init: RequestInit): Promise<KiteResult> {
  try {
    const resp = await doFetch(`${KITE_API}${path}`, {
      ...init,
      headers: { 'X-Kite-Version': '3', 'User-Agent': USER_AGENT, ...init.headers },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let body: KiteBody | null;
    try {
      body = (await resp.json()) as KiteBody | null;
    } catch {
      body = null;
    }
    const errorType = typeof body?.error_type === 'string' ? body.error_type : undefined;
    const ok = resp.ok && body?.status === 'success';
    return { ok, status: resp.status, errorType, data: body?.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

function kiteError(result: KiteResult, step: string): Response {
  const type = result.errorType ? ` ${result.errorType}` : '';
  console.error(`kite: ${step} failed with ${result.status}${type}`);
  if (result.errorType === 'TokenException' || result.status === 403) {
    return error(400, 'The Zerodha login expired or was already used. Sync again.');
  }
  if (result.status === 429) {
    return error(429, 'Zerodha is limiting requests. Try again in a minute.', {
      'Retry-After': '60',
    });
  }
  return error(502, 'Could not reach Zerodha. Try again later.');
}

function randomHex(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (b) => b.toString(16).padStart(2, '0')).join('');
}
