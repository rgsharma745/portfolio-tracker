import { TestBed } from '@angular/core/testing';
import { IndmoneyService } from './indmoney.service';
import { SUPABASE } from './supabase.client';

type Reply = [status: number, body: unknown, headers?: Record<string, string>];

function respond(...replies: Reply[]) {
  const mock = vi.fn();
  for (const [status, body, headers] of replies) {
    mock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers }));
  }
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Supabase's query builder: every filter returns itself, and awaiting it gives the rows. */
function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {
    then: (resolve: (value: unknown) => void) => resolve(result),
  };
  for (const name of ['select', 'eq', 'order', 'limit', 'maybeSingle']) {
    builder[name] = vi.fn(() => builder);
  }
  return builder;
}

function setup(tables: Record<string, { data: unknown; error: unknown }> = {}, session = 'tok') {
  const from = vi.fn((table: string) => query(tables[table] ?? { data: null, error: null }));
  TestBed.configureTestingModule({
    providers: [
      {
        provide: SUPABASE,
        useValue: {
          auth: {
            getSession: () =>
              Promise.resolve({ data: { session: session ? { access_token: session } : null } }),
          },
          from,
        },
      },
    ],
  });
  return { service: TestBed.inject(IndmoneyService), from };
}

const holding = (id: string) => ({ securityId: id, symbol: `S${id}`, quantity: 1 });
const signal = () => new AbortController().signal;

describe('IndmoneyService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('follows every page, with the token in the body only', async () => {
    const mock = respond(
      [200, { holdings: [holding('1')], nextOffset: 1 }],
      [200, { holdings: [holding('2')], nextOffset: null }],
    );
    const { service } = setup();
    const { value } = await service.holdings('secret', signal());
    expect(value?.map((h) => h.securityId)).toEqual(['1', '2']);
    expect(mock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
      { token: 'secret', offset: 0 },
      { token: 'secret', offset: 1 },
    ]);
    for (const [url, init] of mock.mock.calls) {
      expect(url).toBe('/api/indmoney/holdings');
      expect(init.headers.Authorization).toBe('Bearer tok');
    }
  });

  it.each<[string, Reply[]]>([
    [
      'a later page fails',
      [
        [200, { holdings: [holding('1')], nextOffset: 1 }],
        [502, { message: 'Down' }],
      ],
    ],
    [
      'a holding repeats',
      [
        [200, { holdings: [holding('1')], nextOffset: 1 }],
        [200, { holdings: [holding('1')], nextOffset: null }],
      ],
    ],
    ['the offset repeats', [[200, { holdings: [holding('1')], nextOffset: 0 }]]],
  ])('returns no holdings when %s', async (_name, replies) => {
    respond(...replies);
    const answer = await setup().service.holdings('secret', signal());
    expect(answer.value).toBeUndefined();
    expect(answer.error).toBeTruthy();
  });

  it('waits as long as INDmoney asks, then goes on', async () => {
    vi.useFakeTimers();
    const mock = respond(
      [429, {}, { 'Retry-After': '20' }],
      [200, { holdings: [], nextOffset: null }],
    );
    const pending = setup().service.holdings('secret', signal());
    await vi.advanceTimersByTimeAsync(19_000);
    expect(mock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ value: [] });
  });

  it('stops waiting when the sync is closed', async () => {
    const mock = respond([429, {}, { 'Retry-After': '20' }]);
    const controller = new AbortController();
    const pending = setup().service.wallets('secret', controller.signal);
    await vi.waitFor(() => expect(mock).toHaveBeenCalled());
    controller.abort();
    expect((await pending).error).toBeTruthy();
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('signs in once, even when rate limited', async () => {
    const login = { portfolio: 'p1', mpin: '1234', totp: '123456' };
    const mock = respond(
      [200, { token: 'issued' }],
      [429, { message: 'Limited' }, { 'Retry-After': '1' }],
    );
    const { service } = setup();
    expect(await service.signIn(login, signal())).toEqual({ value: 'issued' });
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe('/api/indmoney/sign-in');
    expect(JSON.parse(init.body)).toEqual(login);
    expect(await service.signIn(login, signal())).toEqual({ error: 'Limited' });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('gives up after repeated rate limits', async () => {
    vi.useFakeTimers();
    const limited: Reply = [429, { message: 'Limited' }, { 'Retry-After': '1' }];
    respond(limited, limited, limited, limited);
    const pending = setup().service.wallets('secret', signal());
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await pending).toEqual({ error: 'Limited' });
  });

  it('needs a session, a US account and a reachable server', async () => {
    const mock = respond([200, { userId: '1', accounts: [] }]);
    const { service } = setup();
    expect((await service.profile('secret', signal())).error).toContain('no US stocks account');
    mock.mockRejectedValueOnce(new TypeError('offline'));
    expect((await service.profile('secret', signal())).error).toContain('Could not reach');
    mock.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect((await service.profile('secret', signal())).error).toContain('Sign in again');
    mock.mockResolvedValueOnce(new Response('', { status: 500 }));
    expect((await service.profile('secret', signal())).error).toContain('Could not sync');

    TestBed.resetTestingModule();
    mock.mockClear();
    const signedOut = setup({}, '').service;
    expect((await signedOut.profile('secret', signal())).error).toContain('Sign in again');
    expect(mock).not.toHaveBeenCalled();
  });

  it('reads the tracker’s positions, cash and latest trades', async () => {
    const { service } = setup({
      v_stock_positions: {
        data: [
          {
            id: 'h1',
            symbol: 'SMPL',
            quantity: '1.123456789',
            avg_price: 2,
            invested: 3,
            buy_commission: 0,
          },
        ],
        error: null,
      },
      v_foreign_wallet_balances: { data: null, error: null },
      us_syncs: { data: null, error: null },
      foreign_trades: {
        data: [
          { symbol: 'SMPL', entry_date: '2026-12-02' },
          { symbol: 'SMPL', entry_date: '2026-12-01' },
        ],
        error: null,
      },
    });
    const { value } = await service.tracker('me');
    expect(value).toEqual({
      positions: [{ id: 'h1', symbol: 'SMPL', quantity: '1.123456789', avgPrice: 2, invested: 3 }],
      cash: null,
      hasTrades: true,
      hasSync: false,
      latestTrades: new Map([['SMPL', '2026-12-02']]),
    });
  });

  it.each([
    ['no US stocks', [], [], false],
    ['imported holdings only', [{ symbol: 'SMPL', buy_commission: null }], [], false],
    ['holdings worked out from trades', [{ symbol: 'SMPL', buy_commission: 0 }], [], true],
    ['everything sold', [], [{ symbol: 'SMPL', entry_date: '2026-12-01' }], true],
  ])('knows whether the portfolio has trades: %s', async (_name, positions, trades, expected) => {
    const { service } = setup({
      v_stock_positions: { data: positions, error: null },
      foreign_trades: { data: trades, error: null },
      v_foreign_wallet_balances: { data: null, error: null },
      us_syncs: { data: null, error: null },
    });
    expect((await service.tracker('me')).value?.hasTrades).toBe(expected);
  });

  it('knows whether a sync is already saved', async () => {
    const empty = { data: [], error: null };
    const { service } = setup({
      v_stock_positions: empty,
      foreign_trades: empty,
      v_foreign_wallet_balances: { data: null, error: null },
      us_syncs: { data: { id: 'sync' }, error: null },
    });
    expect((await service.tracker('me')).value?.hasSync).toBe(true);
  });

  it('reports a failed tracker read', async () => {
    const { service } = setup({ v_stock_positions: { data: null, error: { code: 'x' } } });
    expect((await service.tracker('me')).error).toContain('Could not load');
  });
});
