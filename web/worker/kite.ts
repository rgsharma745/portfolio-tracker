// /api/kite/*: sync Indian stock holdings from Zerodha Kite Connect (docs/ARCHITECTURE.md, "Kite").
// GET  /api/kite/accounts  -> [{ id, label }] of the configured Kite apps (never their keys)
// POST /api/kite/login     -> { url, state }: the Zerodha login page for one account
// POST /api/kite/holdings  -> { holdings }: exchanges the one-time request_token, reads the
//                             holdings, then invalidates the access token straight away
// Every route needs the owner's Supabase session (checked against Supabase Auth). The accounts come
// from Settings › Connections, read with that session. Their API secrets stay in Supabase Vault:
// the database returns only the checksum Kite asks for. While no account is saved there, the
// KITE_ACCOUNTS Cloudflare secret is used. Nothing is stored; logs carry status codes only, never
// tokens or bodies. Writes still happen in the browser, under RLS.
import { bearer, error, json } from './http';
import { OwnerApi, callOwnerApi, checkSession, readBody, savedConnections } from './session';

export interface KiteEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  /** Used only while no account is saved in the app. JSON: [{ "id": "a1", "label": "…", "api_key": "…", "api_secret": "…" }] */
  KITE_ACCOUNTS?: string;
}

export interface KiteAccount {
  id: string;
  label: string;
  api_key: string;
  /** Only with KITE_ACCOUNTS; the secret of a saved account never leaves the database. */
  api_secret?: string;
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
const ROUTE = /^\/api\/kite\/(accounts|login|holdings)\/?$/;
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,32}$/;
const REQUEST_TOKEN = /^[A-Za-z0-9]{1,64}$/;
const NOT_SET_UP = 'Kite sync is not set up';

export async function handleKite(
  request: Request,
  env: KiteEnv,
  doFetch: Fetch = fetch,
): Promise<Response> {
  const match = ROUTE.exec(new URL(request.url).pathname);
  if (!match) return error(404, 'Not found');
  const route = match[1];
  const method = route === 'accounts' ? 'GET' : 'POST';
  if (request.method !== method) return error(405, `Use ${method}`, { Allow: method });

  const token = bearer(request);
  if (!token) return error(401, 'Sign in again');
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('kite: worker variables are not set');
    return error(503, NOT_SET_UP);
  }
  const session = await checkSession('kite', SUPABASE_URL, SUPABASE_ANON_KEY, token, doFetch);
  if (session) return session;

  const api: OwnerApi = {
    area: 'kite',
    url: SUPABASE_URL,
    anonKey: SUPABASE_ANON_KEY,
    token,
    doFetch,
  };
  const saved = await savedConnections<KiteAccount>(
    api,
    'kite_accounts',
    'id:account,label,api_key',
  );
  if (saved instanceof Response) return saved;
  const accounts = saved.length ? saved : (parseAccounts(env.KITE_ACCOUNTS) ?? []);
  if (route === 'accounts') {
    return json(200, { accounts: accounts.map(({ id, label }) => ({ id, label })) });
  }
  if (!accounts.length) return error(503, NOT_SET_UP);

  const body = await readBody(request);
  const account = accounts.find((a) => a.id === body?.['account']);
  if (!account) return error(400, 'Unknown Zerodha account');

  if (route === 'login') return login(account);
  const requestToken = body?.['request_token'];
  if (typeof requestToken !== 'string' || !REQUEST_TOKEN.test(requestToken)) {
    return error(400, 'The Zerodha login did not return a valid token. Sync again.');
  }
  const checksum = await sessionChecksum(account, requestToken, api);
  if (checksum instanceof Response) return checksum;
  return holdings(account, requestToken, checksum, doFetch);
}

/** Valid accounts from the secret, or null if it is missing or malformed. */
export function parseAccounts(raw: string | undefined): KiteAccount[] | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.error('kite: KITE_ACCOUNTS is not valid JSON');
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const accounts = parsed.filter(isAccount);
  if (accounts.length !== parsed.length) console.error('kite: KITE_ACCOUNTS has invalid entries');
  return accounts;
}

function isAccount(value: unknown): value is KiteAccount {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a['id'] === 'string' &&
    ACCOUNT_ID.test(a['id']) &&
    typeof a['label'] === 'string' &&
    a['label'].length > 0 &&
    typeof a['api_key'] === 'string' &&
    a['api_key'].length > 0 &&
    typeof a['api_secret'] === 'string' &&
    a['api_secret'].length > 0
  );
}

function login(account: KiteAccount): Response {
  const state = randomHex(16);
  const url = new URL(KITE_LOGIN);
  url.searchParams.set('v', '3');
  url.searchParams.set('api_key', account.api_key);
  // Kite appends redirect_params to the redirect URL, so the callback knows the account.
  url.searchParams.set(
    'redirect_params',
    new URLSearchParams({ account: account.id, state }).toString(),
  );
  return json(200, { url: url.toString(), state });
}

/** Signed by the database for a saved account, or here with the KITE_ACCOUNTS secret. */
async function sessionChecksum(
  { id, api_key, api_secret }: KiteAccount,
  requestToken: string,
  api: OwnerApi,
): Promise<string | Response> {
  if (api_secret) return sha256Hex(api_key + requestToken + api_secret);
  try {
    const resp = await callOwnerApi(api, 'rpc/kite_session_checksum', {
      p_account: id,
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
  account: KiteAccount,
  requestToken: string,
  checksum: string,
  doFetch: Fetch,
): Promise<Response> {
  const session = await kiteCall(doFetch, '/session/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      api_key: account.api_key,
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

  const auth = { Authorization: `token ${account.api_key}:${accessToken}` };
  try {
    const result = await kiteCall(doFetch, '/portfolio/holdings', { headers: auth });
    if (!result.ok) return kiteError(result, 'holdings');
    if (!Array.isArray(result.data)) {
      console.error('kite: holdings response was not a list');
      return error(502, 'Zerodha returned holdings in an unexpected format');
    }
    return json(200, { holdings: result.data.flatMap(normalizeHolding) });
  } finally {
    await invalidate(doFetch, account.api_key, accessToken, auth);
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

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
