import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IndmoneyEnv, handleIndmoney, shape } from './indmoney';

const ENV: IndmoneyEnv = {
  SUPABASE_URL: 'https://db.example.test/',
  SUPABASE_ANON_KEY: 'anon-key',
};
const TOKEN = 'sample.broker-token';
const API = 'https://api.indmoney.com/global';
const HOLDING = {
  security_id: '100001',
  symbol: 'SMPL',
  quantity: 1.5,
  avg_price: 20.25,
  invested_amount: 30.375,
  is_active: true,
  updated_at: '2026-12-01T14:02:11Z',
};
const WALLET = {
  wallet: 'Sample Wallet',
  currency: 'USD',
  trading_balance: 250,
  withdrawable_balance: 200,
  pending_withdrawable_balance: 0,
  blocked_balance: 10,
  actual_trading_balance: 240,
  new_actual_trading_balance: 0,
  actual_withdrawable_balance: 200,
  rewards_balance: 5,
};

function jsonResponse(status: number, body: unknown, headers = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

/** A fetch stub: a valid Supabase session, then `answer` for INDmoney. */
function stub(answer: Response | Error = jsonResponse(200, {}), user = jsonResponse(200, {})) {
  return vi.fn<typeof fetch>(async (input) => {
    if (String(input) === 'https://db.example.test/auth/v1/user') return user;
    if (answer instanceof Error) throw answer;
    return answer;
  });
}

function post(route: string, body: unknown = { token: TOKEN }, headers = {}): Request {
  return new Request(`https://app.example.test/api/indmoney/${route}`, {
    method: 'POST',
    headers: { Authorization: 'Bearer user-token', ...headers },
    body: JSON.stringify(body),
  });
}

const page = (data: object) =>
  jsonResponse(200, {
    status: 'success',
    data: { holdings: [HOLDING], limit: 10, offset: 0, next_offset: 1, has_more: false, ...data },
  });
const wallets = (...rows: object[]) =>
  jsonResponse(200, { success: true, data: { wallets: rows } });
const holdingsReq = (offset: unknown = 0) => post('holdings', { token: TOKEN, offset });

describe('handleIndmoney', () => {
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['orders', 'orders/1', 'portfolio', 'v1/orders', 'holdings/extra', ''])(
    '404s /api/indmoney/%s without calling anything',
    async (route) => {
      const f = stub();
      expect((await handleIndmoney(post(route), ENV, f)).status).toBe(404);
      expect(f).not.toHaveBeenCalled();
    },
  );

  it('allows POST only', async () => {
    const f = stub();
    const resp = await handleIndmoney(
      new Request('https://app.example.test/api/indmoney/wallet'),
      ENV,
      f,
    );
    expect(resp.status).toBe(405);
    expect(f).not.toHaveBeenCalled();
  });

  it('never calls INDmoney without a valid Supabase session', async () => {
    const anonymous = stub();
    const noSession = post('wallet', { token: TOKEN }, { Authorization: '' });
    expect((await handleIndmoney(noSession, ENV, anonymous)).status).toBe(401);
    expect(anonymous).not.toHaveBeenCalled();

    const expired = stub(undefined, jsonResponse(401, {}));
    expect((await handleIndmoney(post('wallet'), ENV, expired)).status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('is unavailable without its settings', async () => {
    expect((await handleIndmoney(post('wallet'), {}, stub())).status).toBe(503);
  });

  it.each([undefined, '', 'Bearer abc', 'a\r\nX-Evil: 1', 'x'.repeat(4097), 42])(
    'refuses the token %j',
    async (token) => {
      const f = stub();
      expect((await handleIndmoney(post('wallet', { token }), ENV, f)).status).toBe(400);
      expect(f).toHaveBeenCalledTimes(1);
    },
  );

  it('sends the raw token by GET, uncached and without following redirects', async () => {
    const f = stub(wallets(WALLET));
    const resp = await handleIndmoney(post('wallet'), ENV, f);
    const [url, init] = f.mock.calls[1];
    expect(url).toBe(`${API}/v1/wallet`);
    expect(init?.method).toBeUndefined();
    expect(init).toMatchObject({ cache: 'no-store', redirect: 'manual' });
    expect(new Headers(init?.headers).get('Authorization')).toBe(TOKEN);
    expect(resp.headers.get('Cache-Control')).toBe('no-store');
    expect(await resp.json()).toEqual({
      wallets: [
        {
          name: 'Sample Wallet',
          trading: 250,
          withdrawable: 200,
          pendingWithdrawal: 0,
          blocked: 10,
          rewards: 5,
        },
      ],
    });
  });

  it('returns the account with only the end of its number', async () => {
    const f = stub(
      jsonResponse(200, {
        success: true,
        data: {
          user_id: 202,
          accounts: [
            { status: 'OPEN', account_no: 'SAMPLE-1234' },
            { status: 'PENDING', account_no: null },
          ],
        },
      }),
    );
    const resp = await handleIndmoney(post('profile'), ENV, f);
    expect(f.mock.calls[1][0]).toBe(`${API}/v1/user/profile`);
    expect(await resp.json()).toEqual({
      userId: '202',
      accounts: [
        { status: 'OPEN', ending: '1234' },
        { status: 'PENDING', ending: null },
      ],
    });
  });

  it.each([
    ['a number as account number', { success: true }, { status: 'OPEN', account_no: 98761234 }],
    ['the other envelope', { status: 'success' }, { status: 'OPEN', account_no: '1234' }],
  ])('accepts a profile with %s', async (_name, envelope, account) => {
    const body = { ...envelope, data: { user_id: '202', accounts: [account] } };
    const resp = await handleIndmoney(post('profile'), ENV, stub(jsonResponse(200, body)));
    expect(await resp.json()).toEqual({
      userId: '202',
      accounts: [{ status: 'OPEN', ending: '1234' }],
    });
  });

  it('reads the live profile, which has one status and no account list', async () => {
    const body = { success: true, data: { user_id: 202, status: 'OPEN' } };
    const resp = await handleIndmoney(post('profile'), ENV, stub(jsonResponse(200, body)));
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({
      userId: '202',
      accounts: [{ status: 'OPEN', ending: null }],
    });
  });

  it('does not invent a missing account status', async () => {
    const body = { success: true, data: { user_id: 202, accounts: [{ status: null }] } };
    const resp = await handleIndmoney(post('profile'), ENV, stub(jsonResponse(200, body)));
    expect(await resp.json()).toMatchObject({
      accounts: [{ status: 'Status unknown', ending: null }],
    });
  });

  it('logs the field names and types of a refused answer, never its values', async () => {
    const body = {
      success: false,
      error: { code: 'account_unavailable', message: 'For Sample Person' },
      data: { user: { id: 20212345 }, accounts: [{ account_no: 'SAMPLE-1234' }] },
    };
    const resp = await handleIndmoney(post('profile'), ENV, stub(jsonResponse(200, body)));
    expect(resp.status).toBe(502);
    expect(((await resp.json()) as { message: string }).message).toContain('account details');
    expect(logged).toHaveBeenCalledWith(
      'indmoney: profile response was not as documented, error account_unavailable: ' +
        '{success: boolean, error: {code: string, message: string}, ' +
        'data: {user: {id: number}, accounts: [{account_no: string}]}}',
    );
    expect(shape({ '98761234': 1, list: [1, 'a', null, 2] })).toBe(
      '{?: number, list: [number | string | null]}',
    );
  });

  it('reads one page of current holdings', async () => {
    const f = stub(page({ has_more: true }));
    const resp = await handleIndmoney(holdingsReq(), ENV, f);
    expect(f.mock.calls[1][0]).toBe(`${API}/v1/portfolio?is_active=true&limit=10&offset=0`);
    expect(await resp.json()).toEqual({
      holdings: [
        {
          securityId: '100001',
          symbol: 'SMPL',
          quantity: 1.5,
          avgPrice: 20.25,
          invested: 30.375,
          updatedAt: '2026-12-01T14:02:11Z',
        },
      ],
      nextOffset: 1,
    });
    const last = await handleIndmoney(holdingsReq(), ENV, stub(page({})));
    expect(await last.json()).toMatchObject({ nextOffset: null });
  });

  it.each([-1, 1.5, 10_001, '0', null])('refuses the offset %j', async (offset) => {
    const f = stub();
    expect((await handleIndmoney(holdingsReq(offset), ENV, f)).status).toBe(400);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a repeated offset', { has_more: true, next_offset: 0 }],
    ['a skipped offset', { has_more: true, next_offset: 5 }],
    ['an empty page with more to come', { holdings: [], has_more: true, next_offset: 0 }],
    ['another page than asked for', { offset: 10 }],
    ['no has_more', { has_more: undefined }],
    ['no list', { holdings: null }],
    ['a closed holding', { holdings: [{ ...HOLDING, is_active: false }] }],
    ['a holding without a quantity', { holdings: [HOLDING, { ...HOLDING, quantity: null }] }],
    ['a text quantity', { holdings: [{ ...HOLDING, quantity: '1.5' }] }],
  ])('refuses holdings with %s', async (_name, data) => {
    const resp = await handleIndmoney(holdingsReq(), ENV, stub(page(data)));
    expect(resp.status).toBe(502);
    expect(await resp.json()).not.toHaveProperty('holdings');
  });

  it('checks `status` for holdings and `success` for the wallet', async () => {
    const wrong = { success: true, data: { holdings: [], offset: 0, has_more: false } };
    const holdings = await handleIndmoney(holdingsReq(), ENV, stub(jsonResponse(200, wrong)));
    expect(holdings.status).toBe(502);
    const swapped = { status: 'success', data: { wallets: [] } };
    const wallet = await handleIndmoney(post('wallet'), ENV, stub(jsonResponse(200, swapped)));
    expect(wallet.status).toBe(502);
  });

  it('refuses a wallet with a missing balance or another currency', async () => {
    for (const change of [{ trading_balance: null }, { currency: 'INR' }]) {
      const f = stub(wallets(WALLET, { ...WALLET, ...change }));
      expect((await handleIndmoney(post('wallet'), ENV, f)).status).toBe(502);
    }
  });

  it('says when the token is refused, without looking like an ended session', async () => {
    const resp = await handleIndmoney(post('wallet'), ENV, stub(jsonResponse(401, {})));
    expect(resp.status).toBe(400);
    expect(await resp.json()).toMatchObject({ message: expect.stringContaining('token') });
  });

  it('passes on how long to wait after a 429', async () => {
    const wait = async (value: string | null) => {
      const headers = value === null ? {} : { 'Retry-After': value };
      const resp = await handleIndmoney(post('wallet'), ENV, stub(jsonResponse(429, {}, headers)));
      expect(resp.status).toBe(429);
      return resp.headers.get('Retry-After');
    };
    expect(await wait('12')).toBe('12');
    expect(await wait('99999')).toBe('300');
    expect(await wait(null)).toBe('60');
  });

  it('reports an outage, a redirect and a broken body, and never logs the token', async () => {
    const answers = [
      new Error(`failed with ${TOKEN}`),
      jsonResponse(503, { error: { message: TOKEN } }),
      new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example.test' } }),
      new Response(`not json ${TOKEN}`),
    ];
    for (const answer of answers) {
      const resp = await handleIndmoney(post('wallet'), ENV, stub(answer));
      expect(resp.status).toBe(502);
      expect(await resp.text()).not.toContain(TOKEN);
    }
    expect(logged).toHaveBeenCalledTimes(answers.length);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(TOKEN);
  });
});

describe('POST /api/indmoney/sign-in', () => {
  const PORTFOLIO = '00000000-0000-4000-8000-000000000001';
  const LOGIN = { portfolio: PORTFOLIO, mpin: '1234', totp: '123456' };
  const SIGN_IN = 'https://api.indmoney.com/generate/token';
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function signInStub({
    answer = jsonResponse(200, { token: TOKEN, expires_in: 1798767000 }) as Response | Error,
    saved = jsonResponse(200, [{ client_id: 'sample-client' }]) as Response | Error,
    user = jsonResponse(200, {}),
  } = {}) {
    return vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/user')) return user;
      const reply = url.includes('/rest/v1/') ? saved : answer;
      if (reply instanceof Error) throw reply;
      return reply;
    });
  }
  const signIn = (f: typeof fetch, change = {}) =>
    handleIndmoney(post('sign-in', { ...LOGIN, ...change }), ENV, f);

  it('sends the saved Client ID with the typed codes and returns only the token', async () => {
    const f = signInStub();
    const resp = await signIn(f);
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({ token: TOKEN });
    expect(resp.headers.get('Cache-Control')).toBe('no-store');

    const [savedUrl, savedInit] = f.mock.calls[1];
    expect(String(savedUrl)).toBe(
      `https://db.example.test/rest/v1/indmoney_accounts?select=client_id&portfolio_id=eq.${PORTFOLIO}`,
    );
    expect(new Headers(savedInit?.headers).get('Authorization')).toBe('Bearer user-token');

    const [url, init] = f.mock.calls[2];
    expect(url).toBe(SIGN_IN);
    expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'manual' });
    expect(new Headers(init?.headers).get('x-api-key')).toBe('sample-client');
    expect(JSON.parse(String(init?.body))).toEqual({ mpin: '1234', totp: '123456' });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it.each([
    { portfolio: 'me' },
    { mpin: '12' },
    { mpin: 1234 },
    { totp: '12345' },
    { totp: '12345a' },
  ])('refuses %j before reading anything', async (change) => {
    const f = signInStub();
    expect((await signIn(f, change)).status).toBe(400);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('needs a valid Supabase session and a saved Client ID', async () => {
    const expired = signInStub({ user: jsonResponse(401, {}) });
    expect((await signIn(expired)).status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);

    const none = signInStub({ saved: jsonResponse(200, []) });
    const resp = await signIn(none);
    expect(resp.status).toBe(400);
    expect(((await resp.json()) as { message: string }).message).toContain(
      'Settings › Connections',
    );
    expect(none).toHaveBeenCalledTimes(2);

    for (const saved of [jsonResponse(500, {}), new Error('network')]) {
      const broken = signInStub({ saved });
      expect((await signIn(broken)).status).toBe(502);
      expect(broken).toHaveBeenCalledTimes(2);
    }
  });

  it.each([
    [400, 'Invalid PIN.', 400, 'did not accept the MPIN'],
    [400, 'MPIN is locked. Please reset your MPIN and try again.', 400, 'MPIN is locked'],
    [
      400,
      'Could not verify MPIN. Ensure your MPIN is set, then try again.',
      400,
      'check your MPIN',
    ],
    [400, 'Invalid TOTP code.', 400, 'did not accept the code'],
    [400, 'Missing required fields: client_id, mpin, totp', 400, 'did not accept the sign-in'],
    [400, 'Too many failed attempts. Locked for 15 minutes.', 400, 'Too many wrong tries'],
    [400, 'Please wait a minute before requesting another token.', 400, 'one sign-in a minute'],
    [403, 'Invalid client or TOTP not enabled.', 400, 'Check the Client ID'],
    [429, undefined, 400, 'one sign-in a minute'],
    [400, 'Something for user 1234', 400, 'did not accept the sign-in'],
    [500, undefined, 502, 'not available'],
    [200, undefined, 502, 'did not return a token'],
  ])('explains %i %j once, without retrying or logging it', async (status, message, code, text) => {
    const f = signInStub({ answer: jsonResponse(status, { message }) });
    const resp = await signIn(f);
    expect(resp.status).toBe(code);
    expect(((await resp.json()) as { message: string }).message).toContain(text);
    expect(f).toHaveBeenCalledTimes(3);
    const lines = JSON.stringify(logged.mock.calls);
    for (const secret of ['1234', 'sample-client', TOKEN]) expect(lines).not.toContain(secret);
  });

  it('is unavailable when INDmoney cannot be reached', async () => {
    const f = signInStub({ answer: new Error('network') });
    expect((await signIn(f)).status).toBe(502);
    expect(f).toHaveBeenCalledTimes(3);
  });
});
