// /api/indmoney/*: read a US stocks account from INDmoney's Global API, for the read-only
// comparison in US stocks › Sync from INDmoney (docs/ARCHITECTURE.md, "INDmoney").
// POST /api/indmoney/sign-in  { portfolio, mpin, totp } -> { token }
// POST /api/indmoney/profile  { token }         -> { userId, accounts }
// POST /api/indmoney/holdings { token, offset } -> { holdings, nextOffset }: one page of up to 10
// POST /api/indmoney/wallet   { token }         -> { wallets }
// Every route needs the owner's Supabase session (checked against Supabase Auth). Sign-in
// exchanges the MPIN and authenticator code the owner typed, with the Client ID saved for the
// portfolio, for an access token; the owner can also paste one. The browser sends that token in the
// body of the other routes, and it goes only to the three GET endpoints below. The MPIN, code and
// token are never stored or logged. That token can also place orders, so
// no other upstream path may be added here without review. A response that is not exactly as
// documented is refused, never trimmed: a dropped row would look like a sold holding.
import { bearer, error, json } from './http';
import { OwnerApi, callOwnerApi, checkSession, portfolioId, readBody } from './session';

export interface IndmoneyEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

export interface IndmoneyAccount {
  status: string;
  /** Last four characters only. */
  ending: string | null;
}

export interface IndmoneyHolding {
  securityId: string;
  symbol: string;
  quantity: number;
  avgPrice: number;
  invested: number | null;
  updatedAt: string | null;
}

export interface IndmoneyWallet {
  name: string;
  trading: number;
  withdrawable: number;
  pendingWithdrawal: number;
  blocked: number;
  rewards: number;
}

export type Fetch = typeof fetch;
type Row = Record<string, unknown>;

export const INDMONEY_API = 'https://api.indmoney.com/global';
export const INDMONEY_SIGN_IN = 'https://api.indmoney.com/generate/token';
export const PAGE_SIZE = 10;
const MAX_OFFSET = 10_000;
const TIMEOUT_MS = 10_000;
const USER_AGENT = 'portfolio-tracker-jobs/1.0';
const ROUTE = /^\/api\/indmoney\/(sign-in|profile|holdings|wallet)\/?$/;
/** Visible ASCII, so the value is safe in a header. */
const TOKEN = /^[\x21-\x7e]{1,4096}$/;
const MPIN = /^\d{4,8}$/;
const TOTP = /^\d{6}$/;

export async function handleIndmoney(
  request: Request,
  env: IndmoneyEnv,
  doFetch: Fetch = fetch,
): Promise<Response> {
  const route = ROUTE.exec(new URL(request.url).pathname)?.[1];
  if (!route) return error(404, 'Not found');
  if (request.method !== 'POST') return error(405, 'Use POST', { Allow: 'POST' });

  const session = bearer(request);
  if (!session) return error(401, 'Sign in again');
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('indmoney: worker variables are not set');
    return error(503, 'INDmoney sync is not set up');
  }
  const refused = await checkSession('indmoney', SUPABASE_URL, SUPABASE_ANON_KEY, session, doFetch);
  if (refused) return refused;

  const body = await readBody(request);
  if (route === 'sign-in') {
    const api = {
      area: 'indmoney',
      url: SUPABASE_URL,
      anonKey: SUPABASE_ANON_KEY,
      token: session,
      doFetch,
    };
    return signIn(api, body);
  }
  const token = body?.['token'];
  if (typeof token !== 'string' || !TOKEN.test(token)) {
    return error(400, 'Paste the access token from INDmoney.');
  }
  if (route === 'profile') return profile(token, doFetch);
  if (route === 'wallet') return wallet(token, doFetch);
  const offset = body?.['offset'];
  if (!isOffset(offset)) return error(400, 'The holdings page is not valid.');
  return holdings(token, offset, doFetch);
}

async function signIn(api: OwnerApi, body: Row | null): Promise<Response> {
  const portfolio = portfolioId(body);
  const mpin = body?.['mpin'];
  const totp = body?.['totp'];
  if (!portfolio) return error(400, 'Choose a portfolio.');
  if (typeof mpin !== 'string' || !MPIN.test(mpin)) return error(400, 'Enter your MPIN.');
  if (typeof totp !== 'string' || !TOTP.test(totp)) return error(400, 'Enter the 6-digit code.');
  const clientId = await savedClientId(api, portfolio);
  if (clientId instanceof Response) return clientId;

  // Sent once and never retried: wrong tries lock the owner out at INDmoney.
  const { doFetch } = api;
  const result = await send(
    INDMONEY_SIGN_IN,
    {
      method: 'POST',
      headers: { 'x-api-key': clientId, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mpin, totp }),
    },
    doFetch,
  );
  if (!result.ok) return signInError(result);
  const token = result.body?.['token'];
  if (typeof token === 'string' && TOKEN.test(token)) return json(200, { token });
  console.error('indmoney: sign-in response was not as documented');
  return error(502, 'INDmoney did not return a token. Try again in a minute with a new code.');
}

/** The portfolio's Client ID, or the response to send without one. */
async function savedClientId(api: OwnerApi, portfolio: string): Promise<string | Response> {
  try {
    const resp = await callOwnerApi(
      api,
      `indmoney_accounts?select=client_id&portfolio_id=eq.${portfolio}`,
    );
    if (resp.ok) {
      const rows = (await resp.json()) as { client_id: string }[];
      return (
        rows[0]?.client_id ??
        error(400, 'Add the INDmoney Client ID for this portfolio in Settings › Connections.')
      );
    }
    console.error(`indmoney: reading the connection failed with ${resp.status}`);
  } catch {
    console.error('indmoney: reading the connection failed');
  }
  return error(502, 'Could not read the INDmoney connection. Try again.');
}

/** INDmoney's documented sign-in errors, and what the owner can do about each. */
const SIGN_IN_ERRORS: [RegExp, string][] = [
  [/too many failed/i, 'Too many wrong tries. INDmoney has locked sign-in for up to an hour.'],
  [
    /wait a minute|in progress/i,
    'INDmoney allows one sign-in a minute. Wait, then use a new code.',
  ],
  [/mpin is locked/i, 'Your INDmoney MPIN is locked. Reset it in the INDmoney app.'],
  [/verify mpin/i, 'INDmoney could not check your MPIN. Make sure it is set in the INDmoney app.'],
  [/invalid pin/i, 'INDmoney did not accept the MPIN. Repeated wrong tries can lock it.'],
  [/invalid client/i, 'Check the Client ID in Settings › Connections, and that TOTP is on.'],
  [
    /(invalid|validate) totp/i,
    'INDmoney did not accept the code. Wait for the next one and try again.',
  ],
];

function signInError(result: ReadResult): Response {
  // The status only: the message could describe the account.
  console.error(`indmoney: sign-in failed with ${result.status}`);
  const said = result.body?.['message'];
  const known = SIGN_IN_ERRORS.find(([text]) => typeof said === 'string' && text.test(said));
  if (known) return error(400, known[1]);
  if (result.status === 429) {
    return error(400, 'INDmoney allows one sign-in a minute. Wait, then use a new code.');
  }
  if (result.status >= 400 && result.status < 500) {
    return error(400, 'INDmoney did not accept the sign-in. Check your MPIN and use a new code.');
  }
  return error(502, 'INDmoney is not available right now. Try again in a minute with a new code.');
}

async function profile(token: string, doFetch: Fetch): Promise<Response> {
  const result = await read('/v1/user/profile', token, doFetch);
  if (!result.ok) return upstreamError(result, 'profile');
  // Only shown, so the owner can check the account: small differences from the documentation are
  // accepted here. Holdings and wallet stay strict, because a wrong figure there would mislead.
  const succeeded = result.body?.['success'] === true || result.body?.['status'] === 'success';
  const data = succeeded ? record(result.body?.['data']) : null;
  const id = data?.['user_id'];
  // The documentation lists `accounts`; the live API sends one `status` beside the user ID.
  const single = data && data['accounts'] === undefined && typeof data['status'] === 'string';
  const accounts = all(single ? [{ status: data['status'] }] : data?.['accounts'], toAccount);
  const userId = typeof id === 'number' || typeof id === 'string' ? String(id) : '';
  return userId && accounts ? json(200, { userId, accounts }) : unexpected('profile', result.body);
}

async function wallet(token: string, doFetch: Fetch): Promise<Response> {
  const result = await read('/v1/wallet', token, doFetch);
  if (!result.ok) return upstreamError(result, 'wallet');
  const data = result.body?.['success'] === true ? record(result.body['data']) : null;
  const wallets = all(data?.['wallets'], toWallet);
  return wallets ? json(200, { wallets }) : unexpected('wallet', result.body);
}

async function holdings(token: string, offset: number, doFetch: Fetch): Promise<Response> {
  const query = `is_active=true&limit=${PAGE_SIZE}&offset=${offset}`;
  const result = await read(`/v1/portfolio?${query}`, token, doFetch);
  if (!result.ok) return upstreamError(result, 'holdings');
  const data = result.body?.['status'] === 'success' ? record(result.body['data']) : null;
  const rows = all(data?.['holdings'], toHolding);
  const more = data?.['has_more'];
  if (!data || !rows || data['offset'] !== offset || typeof more !== 'boolean') {
    return unexpected('holdings', result.body);
  }
  if (!more) return json(200, { holdings: rows, nextOffset: null });
  // The next page must start right after this one, or a holding was skipped or repeated.
  const next = data['next_offset'];
  if (!rows.length || next !== offset + rows.length || !isOffset(next)) {
    return unexpected('holdings', result.body);
  }
  return json(200, { holdings: rows, nextOffset: next });
}

function isOffset(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_OFFSET;
}

/** Every entry converted, or null when the list or any entry is not as documented. */
function all<T>(value: unknown, convert: (row: Row) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const converted: T[] = [];
  for (const item of value) {
    const row = record(item);
    const result = row && convert(row);
    if (!result) return null;
    converted.push(result);
  }
  return converted;
}

function toAccount(row: Row): IndmoneyAccount | null {
  const { status, account_no: number } = row;
  const known = typeof number === 'string' || typeof number === 'number';
  return {
    status: typeof status === 'string' && status ? status : 'Status unknown',
    ending: known && number !== '' ? String(number).slice(-4) : null,
  };
}

function toHolding(row: Row): IndmoneyHolding | null {
  const { security_id: securityId, symbol, updated_at: updated } = row;
  const quantity = finite(row['quantity']);
  const avgPrice = finite(row['avg_price']);
  const invested = row['invested_amount'] ?? null;
  // Only current holdings were asked for, so a closed one means the answer cannot be trusted.
  if (row['is_active'] !== true || quantity === null || quantity <= 0 || avgPrice === null) {
    return null;
  }
  if (typeof securityId !== 'string' || !securityId) return null;
  if (typeof symbol !== 'string' || !symbol.trim()) return null;
  if (invested !== null && finite(invested) === null) return null;
  const dated = typeof updated === 'string' && !Number.isNaN(Date.parse(updated));
  return {
    securityId,
    symbol: symbol.trim(),
    quantity,
    avgPrice,
    invested: finite(invested),
    updatedAt: dated ? updated : null,
  };
}

function toWallet(row: Row): IndmoneyWallet | null {
  const name = row['wallet'];
  const trading = finite(row['trading_balance']);
  const withdrawable = finite(row['withdrawable_balance']);
  const pendingWithdrawal = finite(row['pending_withdrawable_balance']);
  const blocked = finite(row['blocked_balance']);
  const rewards = finite(row['rewards_balance']);
  if (typeof name !== 'string' || row['currency'] !== 'USD') return null;
  // A missing balance is not zero cash.
  if (
    trading === null ||
    withdrawable === null ||
    pendingWithdrawal === null ||
    blocked === null ||
    rewards === null
  ) {
    return null;
  }
  return { name, trading, withdrawable, pendingWithdrawal, blocked, rewards };
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function record(value: unknown): Row | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Row)
    : null;
}

interface ReadResult {
  ok: boolean;
  status: number;
  retryAfter: string | null;
  body: Row | null;
}

type ReadPath = '/v1/user/profile' | '/v1/wallet' | `/v1/portfolio?${string}`;

function read(path: ReadPath, token: string, doFetch: Fetch): Promise<ReadResult> {
  // INDmoney takes the token as it is, without "Bearer".
  return send(`${INDMONEY_API}${path}`, { headers: { Authorization: token } }, doFetch);
}

async function send(
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: string },
  doFetch: Fetch,
): Promise<ReadResult> {
  try {
    const resp = await doFetch(url, {
      ...init,
      headers: { ...init.headers, 'User-Agent': USER_AGENT },
      cache: 'no-store',
      // Never follow a redirect: it would carry the credentials to another address.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let body: Row | null = null;
    try {
      body = record(await resp.json());
    } catch {
      // Not JSON: the callers treat a missing body as unexpected.
    }
    return {
      ok: resp.ok,
      status: resp.status,
      retryAfter: resp.headers.get('Retry-After'),
      body,
    };
  } catch {
    return { ok: false, status: 0, retryAfter: null, body: null };
  }
}

function upstreamError(result: ReadResult, step: string): Response {
  console.error(`indmoney: ${step} failed with ${result.status}`);
  if (result.status === 401 || result.status === 403) {
    // Not 401: the app reads that as its own session having ended.
    return error(400, 'INDmoney did not accept the token. Generate a new one and try again.');
  }
  if (result.status === 429) {
    const seconds = Number(result.retryAfter);
    const wait = Number.isInteger(seconds) && seconds > 0 ? Math.min(seconds, 300) : 60;
    return error(429, 'INDmoney is limiting requests. Try again in a minute.', {
      'Retry-After': String(wait),
    });
  }
  return error(502, 'INDmoney is not available right now. Try again in a minute.');
}

const STEP_NAMES = { profile: 'account details', holdings: 'holdings', wallet: 'wallet' };

function unexpected(step: keyof typeof STEP_NAMES, body: Row | null): Response {
  const code = record(body?.['error'])?.['code'];
  const reason = typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? `, error ${code}` : '';
  console.error(`indmoney: ${step} response was not as documented${reason}: ${shape(body)}`);
  return error(
    502,
    `INDmoney sent ${STEP_NAMES[step]} in a form this app does not know, so nothing was compared.`,
  );
}

/** Field names and types for the log, never a value: enough to see what INDmoney changed. */
export function shape(value: unknown, depth = 0): string {
  if (value === null) return 'null';
  if (typeof value !== 'object') return typeof value;
  if (depth === 4) return 'object';
  if (Array.isArray(value)) {
    const kinds = new Set(value.map((item) => shape(item, depth + 1)));
    return `[${[...kinds].slice(0, 3).join(' | ')}]`;
  }
  const fields = Object.entries(value).map(([name, item]) => {
    // A name with other characters could be data, such as an account number used as a key.
    const safe = /^[A-Za-z_]{1,40}$/.test(name) ? name : '?';
    return `${safe}: ${shape(item, depth + 1)}`;
  });
  return `{${fields.slice(0, 30).join(', ')}}`;
}
