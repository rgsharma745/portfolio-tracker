import { afterEach, describe, expect, it, vi } from 'vitest';
import { KiteEnv, handleKite, normalizeHolding, parseAccounts, sha256Hex } from './kite';

const ACCOUNTS = [
  { id: 'a1', label: 'First', api_key: 'key-one', api_secret: 'secret-one' },
  { id: 'a2', label: 'Second', api_key: 'key-two', api_secret: 'secret-two' },
];
const ENV: KiteEnv = {
  SUPABASE_URL: 'https://db.example.test/',
  SUPABASE_ANON_KEY: 'anon-key',
  KITE_ACCOUNTS: JSON.stringify(ACCOUNTS),
};
const HOLDING = {
  tradingsymbol: 'SMPL',
  exchange: 'NSE',
  isin: 'INE000A01010',
  quantity: 10,
  t1_quantity: 2,
  average_price: 101.5,
  last_price: 120,
  pnl: 185,
};

function req(path: string, init: RequestInit & { json?: unknown } = {}): Request {
  const { json, ...rest } = init;
  return new Request(`https://app.example.test${path}`, {
    method: json === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer user-token' },
    ...(json === undefined ? {} : { body: JSON.stringify(json) }),
    ...rest,
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface Answers {
  user?: Response | Error;
  session?: Response | Error;
  holdings?: Response;
  logout?: Response;
  saved?: Response;
  checksum?: Response;
}

/** A fetch stub for Supabase Auth and the Kite API, recording each call. */
function stub(answers: Answers = {}) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const pick = (answer: Response | Error | undefined, fallback: () => Response) => {
      if (answer instanceof Error) throw answer;
      return answer ?? fallback();
    };
    if (url === 'https://db.example.test/auth/v1/user') {
      return pick(answers.user, () => jsonResponse(200, { id: 'owner' }));
    }
    if (url.startsWith('https://db.example.test/rest/v1/kite_accounts?')) {
      return answers.saved ?? jsonResponse(200, []);
    }
    if (url === 'https://db.example.test/rest/v1/rpc/kite_session_checksum') {
      return answers.checksum ?? jsonResponse(200, 'signed-by-the-database');
    }
    if (url === 'https://api.kite.trade/session/token' && init?.method === 'POST') {
      return pick(answers.session, () =>
        jsonResponse(200, { status: 'success', data: { access_token: 'access-xyz' } }),
      );
    }
    if (url === 'https://api.kite.trade/portfolio/holdings') {
      return answers.holdings ?? jsonResponse(200, { status: 'success', data: [HOLDING] });
    }
    if (url.startsWith('https://api.kite.trade/session/token?') && init?.method === 'DELETE') {
      return answers.logout ?? jsonResponse(200, { status: 'success', data: true });
    }
    throw new Error(`unexpected ${init?.method ?? 'GET'} ${url}`);
  });
}

const calls = (f: ReturnType<typeof stub>) =>
  f.mock.calls.map(([u, init]) => `${init?.method ?? 'GET'} ${String(u).split('?')[0]}`);

const holdingsReq = (body: unknown = { account: 'a2', request_token: 'reqTok123' }) =>
  req('/api/kite/holdings', { json: body });

describe('handleKite', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('404s an unknown route and 405s the wrong method', async () => {
    const f = stub();
    expect((await handleKite(req('/api/kite/orders'), ENV, f)).status).toBe(404);
    const wrong = await handleKite(req('/api/kite/login'), ENV, f);
    expect(wrong.status).toBe(405);
    expect(wrong.headers.get('Allow')).toBe('POST');
    expect(f).not.toHaveBeenCalled();
  });

  it('requires a bearer token and a valid Supabase session', async () => {
    const f = stub({ user: jsonResponse(401, {}) });
    const noToken = await handleKite(req('/api/kite/accounts', { headers: {} }), ENV, f);
    expect(noToken.status).toBe(401);
    expect(f).not.toHaveBeenCalled();

    const bad = await handleKite(req('/api/kite/accounts'), ENV, f);
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ status: 'error', message: 'Sign in again' });
    const [, init] = f.mock.calls[0];
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer user-token');
    expect(new Headers(init?.headers).get('apikey')).toBe('anon-key');
  });

  it('502s when Supabase Auth cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const resp = await handleKite(req('/api/kite/accounts'), ENV, stub({ user: new Error('x') }));
    expect(resp.status).toBe(502);
  });

  it('503s when the Supabase variables are missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const resp = await handleKite(req('/api/kite/accounts'), { KITE_ACCOUNTS: '[]' }, stub());
    expect(resp.status).toBe(503);
  });

  it('lists account ids and labels, never keys or secrets', async () => {
    const resp = await handleKite(req('/api/kite/accounts'), ENV, stub());
    expect(resp.status).toBe(200);
    expect(resp.headers.get('Cache-Control')).toBe('no-store');
    const text = await resp.text();
    expect(JSON.parse(text)).toEqual({
      accounts: [
        { id: 'a1', label: 'First' },
        { id: 'a2', label: 'Second' },
      ],
    });
    expect(text).not.toContain('key-');
    expect(text).not.toContain('secret');
  });

  it('lists no accounts when Kite is not configured, and refuses login', async () => {
    const env = { ...ENV, KITE_ACCOUNTS: undefined };
    const list = await handleKite(req('/api/kite/accounts'), env, stub());
    expect(await list.json()).toEqual({ accounts: [] });
    const login = await handleKite(
      req('/api/kite/login', { json: { account: 'a1' } }),
      env,
      stub(),
    );
    expect(login.status).toBe(503);
  });

  it('builds the Zerodha login URL with the account and a fresh state', async () => {
    const resp = await handleKite(req('/api/kite/login', { json: { account: 'a2' } }), ENV, stub());
    expect(resp.status).toBe(200);
    const body = (await resp.json()) as { url: string; state: string };
    expect(body.state).toMatch(/^[0-9a-f]{32}$/);
    const url = new URL(body.url);
    expect(url.origin + url.pathname).toBe('https://kite.zerodha.com/connect/login');
    expect(url.searchParams.get('v')).toBe('3');
    expect(url.searchParams.get('api_key')).toBe('key-two');
    const params = new URLSearchParams(url.searchParams.get('redirect_params') ?? '');
    expect(params.get('account')).toBe('a2');
    expect(params.get('state')).toBe(body.state);
    expect(body.url).not.toContain('secret-two');

    const again = await handleKite(
      req('/api/kite/login', { json: { account: 'a2' } }),
      ENV,
      stub(),
    );
    expect(((await again.json()) as { state: string }).state).not.toBe(body.state);
  });

  it('400s an unknown account or a malformed request token', async () => {
    const f = stub();
    const unknown = await handleKite(holdingsReq({ account: 'zz', request_token: 'abc' }), ENV, f);
    expect(unknown.status).toBe(400);
    const badToken = await handleKite(holdingsReq({ account: 'a1', request_token: 'a b' }), ENV, f);
    expect(badToken.status).toBe(400);
    const notJson = await handleKite(
      req('/api/kite/holdings', { method: 'POST', body: 'nope' }),
      ENV,
      f,
    );
    expect(notJson.status).toBe(400);
    expect(calls(f).every((c) => c.includes('https://db.example.test/'))).toBe(true);
  });

  it('exchanges the request token with the checksum, reads holdings and logs out', async () => {
    const f = stub();
    const resp = await handleKite(holdingsReq(), ENV, f);
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({
      holdings: [
        {
          tradingsymbol: 'SMPL',
          exchange: 'NSE',
          isin: 'INE000A01010',
          quantity: 10,
          t1_quantity: 2,
          average_price: 101.5,
        },
      ],
    });
    expect(calls(f)).toEqual([
      'GET https://db.example.test/auth/v1/user',
      'GET https://db.example.test/rest/v1/kite_accounts',
      'POST https://api.kite.trade/session/token',
      'GET https://api.kite.trade/portfolio/holdings',
      'DELETE https://api.kite.trade/session/token',
    ]);

    const session = new URLSearchParams(String(f.mock.calls[2][1]?.body));
    expect(session.get('api_key')).toBe('key-two');
    expect(session.get('request_token')).toBe('reqTok123');
    expect(session.get('checksum')).toBe(await sha256Hex('key-tworeqTok123secret-two'));
    expect(new Headers(f.mock.calls[2][1]?.headers).get('X-Kite-Version')).toBe('3');
    expect(new Headers(f.mock.calls[2][1]?.headers).get('User-Agent')).toBe(
      'portfolio-tracker-jobs/1.0',
    );

    const holdingsHeaders = new Headers(f.mock.calls[3][1]?.headers);
    expect(holdingsHeaders.get('Authorization')).toBe('token key-two:access-xyz');
    const logoutUrl = new URL(String(f.mock.calls[4][0]));
    expect(logoutUrl.searchParams.get('api_key')).toBe('key-two');
    expect(logoutUrl.searchParams.get('access_token')).toBe('access-xyz');
  });

  it('signs in to a saved account with the checksum from the database', async () => {
    const saved = () => jsonResponse(200, [{ id: 'b1', label: 'Saved', api_key: 'key-saved' }]);
    const list = await handleKite(req('/api/kite/accounts'), ENV, stub({ saved: saved() }));
    expect(await list.json()).toEqual({ accounts: [{ id: 'b1', label: 'Saved' }] });
    const old = await handleKite(holdingsReq(), ENV, stub({ saved: saved() }));
    expect(old.status).toBe(400);

    const f = stub({ saved: saved() });
    const body = { account: 'b1', request_token: 'reqTok123' };
    expect((await handleKite(holdingsReq(body), ENV, f)).status).toBe(200);
    const [signUrl, sign] = f.mock.calls[2];
    expect(String(signUrl)).toContain('/rpc/kite_session_checksum');
    expect(new Headers(sign?.headers).get('Authorization')).toBe('Bearer user-token');
    expect(JSON.parse(String(sign?.body))).toEqual({
      p_account: 'b1',
      p_request_token: 'reqTok123',
    });
    const session = new URLSearchParams(String(f.mock.calls[3][1]?.body));
    expect(session.get('api_key')).toBe('key-saved');
    expect(session.get('checksum')).toBe('signed-by-the-database');
  });

  it('502s when the connections cannot be read or signed, without falling back', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unread = stub({ saved: jsonResponse(500, { message: 'internal detail' }) });
    const resp = await handleKite(req('/api/kite/accounts'), ENV, unread);
    expect(resp.status).toBe(502);
    expect(await resp.text()).not.toContain('internal detail');
    const unsigned = stub({
      saved: jsonResponse(200, [{ id: 'a2', label: 'Saved', api_key: 'key-saved' }]),
      checksum: jsonResponse(400, { message: 'internal detail' }),
    });
    expect((await handleKite(holdingsReq(), ENV, unsigned)).status).toBe(502);
    expect(calls(unsigned).some((c) => c.includes('api.kite.trade'))).toBe(false);
    expect(log.mock.calls.flat().join(' ')).not.toMatch(/key-saved|reqTok123|internal/);
  });

  it('maps an expired or reused request token to a retry message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = stub({
      session: jsonResponse(403, {
        status: 'error',
        error_type: 'TokenException',
        message: 'Token is invalid or has expired.',
      }),
    });
    const resp = await handleKite(holdingsReq(), ENV, f);
    expect(resp.status).toBe(400);
    expect(((await resp.json()) as { message: string }).message).toMatch(/expired/);
    expect(calls(f)).toHaveLength(3);
    expect(log).toHaveBeenCalledWith('kite: session failed with 403 TokenException');
  });

  it('passes on Zerodha rate limiting with Retry-After', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = stub({
      session: jsonResponse(429, { status: 'error', error_type: 'NetworkException' }),
    });
    const resp = await handleKite(holdingsReq(), ENV, f);
    expect(resp.status).toBe(429);
    expect(resp.headers.get('Retry-After')).toBe('60');
  });

  it('502s when Zerodha cannot be reached or returns no access token', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const down = await handleKite(holdingsReq(), ENV, stub({ session: new Error('down') }));
    expect(down.status).toBe(502);
    const empty = await handleKite(
      holdingsReq(),
      ENV,
      stub({ session: jsonResponse(200, { status: 'success', data: {} }) }),
    );
    expect(empty.status).toBe(502);
  });

  it('still logs out when reading holdings fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = stub({
      holdings: jsonResponse(500, { status: 'error', error_type: 'GeneralException' }),
    });
    const resp = await handleKite(holdingsReq(), ENV, f);
    expect(resp.status).toBe(502);
    expect(calls(f).at(-1)).toBe('DELETE https://api.kite.trade/session/token');

    const odd = stub({ holdings: jsonResponse(200, { status: 'success', data: { SMPL: 1 } }) });
    expect((await handleKite(holdingsReq(), ENV, odd)).status).toBe(502);
    expect(calls(odd).at(-1)).toBe('DELETE https://api.kite.trade/session/token');
  });

  it('never logs a token, key or secret', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await handleKite(
      holdingsReq(),
      ENV,
      stub({
        holdings: jsonResponse(500, { status: 'error' }),
        logout: jsonResponse(500, { status: 'error' }),
      }),
    );
    expect(log).toHaveBeenCalled();
    const logged = log.mock.calls.flat().join(' ');
    for (const secret of ['user-token', 'reqTok123', 'access-xyz', 'key-two', 'secret-two']) {
      expect(logged).not.toContain(secret);
    }
  });
});

describe('parseAccounts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads valid accounts and drops malformed ones', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(parseAccounts(undefined)).toBeNull();
    expect(parseAccounts('not json')).toBeNull();
    expect(parseAccounts('{}')).toBeNull();
    expect(
      parseAccounts(
        JSON.stringify([ACCOUNTS[0], { id: 'bad id', label: 'x', api_key: 'k', api_secret: 's' }]),
      ),
    ).toEqual([ACCOUNTS[0]]);
    expect(log.mock.calls.flat().join(' ')).not.toContain('secret-one');
  });
});

describe('normalizeHolding', () => {
  it('keeps only well-formed rows and the fields the import needs', () => {
    expect(normalizeHolding(null)).toEqual([]);
    expect(normalizeHolding({ tradingsymbol: 'X', quantity: 'ten', average_price: 1 })).toEqual([]);
    expect(
      normalizeHolding({ tradingsymbol: 'X', quantity: 1, average_price: Number.NaN }),
    ).toEqual([]);
    expect(normalizeHolding({ tradingsymbol: 'X', quantity: 1, average_price: 2 })).toEqual([
      { tradingsymbol: 'X', exchange: '', isin: '', quantity: 1, t1_quantity: 0, average_price: 2 },
    ]);
  });
});

describe('sha256Hex', () => {
  it('matches the SHA-256 test vector', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
