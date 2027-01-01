// /api/indmoney/*: read a US stocks account from INDmoney's Global API, for the read-only
// comparison in US stocks › Sync from INDmoney (docs/ARCHITECTURE.md, "INDmoney").
// POST /api/indmoney/profile  { token }         -> { userId, accounts }
// POST /api/indmoney/holdings { token, offset } -> { holdings, nextOffset }: one page of up to 10
// POST /api/indmoney/wallet   { token }         -> { wallets }
// Every route needs the owner's Supabase session (checked against Supabase Auth). The owner pastes
// an INDmoney access token for one sync: it arrives in the body, goes only to the three GET
// endpoints below and is never stored, logged or returned. That token can also place orders, so
// no other upstream path may be added here without review. A response that is not exactly as
// documented is refused, never trimmed: a dropped row would look like a sold holding.
import { bearer, error, json } from './http';
import { checkSession, readBody } from './session';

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
export const PAGE_SIZE = 10;
const MAX_OFFSET = 10_000;
const TIMEOUT_MS = 10_000;
const USER_AGENT = 'portfolio-tracker-jobs/1.0';
const ROUTE = /^\/api\/indmoney\/(profile|holdings|wallet)\/?$/;
/** Visible ASCII, so the value is safe in a header. */
const TOKEN = /^[\x21-\x7e]{1,4096}$/;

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

async function profile(token: string, doFetch: Fetch): Promise<Response> {
  const result = await read('/v1/user/profile', token, doFetch);
  if (!result.ok) return upstreamError(result, 'profile');
  const data = result.body?.['success'] === true ? record(result.body['data']) : null;
  const id = data?.['user_id'];
  const accounts = all(data?.['accounts'], toAccount);
  const userId = typeof id === 'number' || typeof id === 'string' ? String(id) : '';
  return userId && accounts ? json(200, { userId, accounts }) : unexpected('profile');
}

async function wallet(token: string, doFetch: Fetch): Promise<Response> {
  const result = await read('/v1/wallet', token, doFetch);
  if (!result.ok) return upstreamError(result, 'wallet');
  const data = result.body?.['success'] === true ? record(result.body['data']) : null;
  const wallets = all(data?.['wallets'], toWallet);
  return wallets ? json(200, { wallets }) : unexpected('wallet');
}

async function holdings(token: string, offset: number, doFetch: Fetch): Promise<Response> {
  const query = `is_active=true&limit=${PAGE_SIZE}&offset=${offset}`;
  const result = await read(`/v1/portfolio?${query}`, token, doFetch);
  if (!result.ok) return upstreamError(result, 'holdings');
  const data = result.body?.['status'] === 'success' ? record(result.body['data']) : null;
  const rows = all(data?.['holdings'], toHolding);
  const more = data?.['has_more'];
  if (!data || !rows || data['offset'] !== offset || typeof more !== 'boolean') {
    return unexpected('holdings');
  }
  if (!more) return json(200, { holdings: rows, nextOffset: null });
  // The next page must start right after this one, or a holding was skipped or repeated.
  const next = data['next_offset'];
  if (!rows.length || next !== offset + rows.length || !isOffset(next)) {
    return unexpected('holdings');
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
  const number = row['account_no'];
  if (typeof row['status'] !== 'string') return null;
  if (number !== null && number !== undefined && typeof number !== 'string') return null;
  return { status: row['status'], ending: number ? number.slice(-4) : null };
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

async function read(path: ReadPath, token: string, doFetch: Fetch): Promise<ReadResult> {
  try {
    const resp = await doFetch(`${INDMONEY_API}${path}`, {
      // INDmoney takes the token as it is, without "Bearer".
      headers: { Authorization: token, 'User-Agent': USER_AGENT },
      cache: 'no-store',
      // Never follow a redirect: it would carry the token to another address.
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

function unexpected(step: string): Response {
  console.error(`indmoney: ${step} response was incomplete or not as documented`);
  return error(502, 'INDmoney sent incomplete data, so nothing was compared. Try again later.');
}
