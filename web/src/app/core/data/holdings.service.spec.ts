import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { HoldingsService } from './holdings.service';
import { MarketService } from './market.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

interface Call {
  table: string;
  op: string;
  args: unknown[];
}

/**
 * A query builder that records each call and answers reads with `rows[table]`.
 * `errors[table]` makes that table's reads and writes fail with the given Postgres error.
 */
function fakeSupabase(rows: Record<string, unknown[]>, errors: Record<string, object> = {}) {
  const calls: Call[] = [];
  const client = {
    from: (table: string) => {
      const error = errors[table] ?? null;
      const result = { data: error ? null : (rows[table] ?? []), error };
      const builder = {
        then: (resolve: (v: unknown) => void) => resolve(result),
        maybeSingle: () => Promise.resolve({ data: rows[table]?.[0] ?? null, error }),
      } as Record<string, unknown>;
      for (const op of [
        'select',
        'order',
        'eq',
        'in',
        'limit',
        'range',
        'insert',
        'update',
        'upsert',
        'delete',
      ]) {
        builder[op] = (...args: unknown[]) => {
          calls.push({ table, op, args });
          return builder;
        };
      }
      return builder;
    },
  };
  return {
    client,
    calls,
    writes: () =>
      calls.filter(
        (c) =>
          !c.table.startsWith('v_') &&
          c.table !== 'foreign_wallet_movements' &&
          c.op !== 'select' &&
          c.op !== 'order' &&
          c.op !== 'range',
      ),
  };
}

function create(
  rows: Record<string, unknown[]> = {},
  errors: Record<string, object> = {},
  signedIn = false,
) {
  const fake = fakeSupabase(rows, errors);
  const isSignedIn = signal(signedIn);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: fake.client },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  return {
    holdings: TestBed.inject(HoldingsService),
    market: TestBed.inject(MarketService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    ...fake,
  };
}

const usdInr = {
  pair: 'USDINR',
  rate: 84.5,
  prev_rate: 84,
  rate_date: '2026-11-10',
  is_manual: false,
};

describe('HoldingsService', () => {
  it('loads holdings and market data together and marks the data fresh', async () => {
    const { holdings, refresher } = create({
      mf_holdings: [{ id: 'f' }],
      stock_holdings: [{ id: 's', market: 'IN' }],
      savings_accounts: [{ id: 'b' }],
      fx_latest: [usdInr],
      foreign_wallet_movements: [
        { portfolio_id: 'p', side: 'deposit', amount: 25, exchange_rate: 90, inr_amount: 2251 },
        { portfolio_id: 'p', side: 'dividend', amount: 2, exchange_rate: null, inr_amount: null },
        { portfolio_id: 'other', side: 'deposit', amount: 5, exchange_rate: 90, inr_amount: 450 },
      ],
    });
    const done = holdings.load();
    expect(holdings.loading()).toBe(true);
    await done;
    expect(holdings.loading()).toBe(false);
    expect(holdings.loaded()).toBe(true);
    expect(holdings.mf()).toEqual([{ id: 'f' }]);
    expect(holdings.stocks()).toEqual([{ id: 's', market: 'IN' }]);
    expect(holdings.savings()).toEqual([{ id: 'b' }]);
    expect(holdings.usdInr()).toBe(84.5);
    expect(holdings.foreignFundingRates().get('p')).toBe(90);
    expect(holdings.foreignDeposited(['p'])).toEqual({ usd: 25, inr: 2251 });
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('keeps the previous data and shows an error when a query fails', async () => {
    const { holdings } = create({}, { stock_price_latest: { code: '500' } });
    await holdings.load();
    expect(holdings.error()).toBe('Could not load your holdings.');
    expect(holdings.loaded()).toBe(false);
  });

  it('loads when signed in, and forgets the data after signing out', async () => {
    const { holdings, calls, isSignedIn } = create({ mf_holdings: [{ id: 'f' }] }, {}, true);
    TestBed.tick();
    await vi.waitFor(() => expect(holdings.loaded()).toBe(true));
    expect(calls.some((c) => c.table === 'mf_holdings' && c.op === 'select')).toBe(true);
    expect(holdings.mf()).toHaveLength(1);
    isSignedIn.set(false);
    TestBed.tick();
    expect(holdings.loaded()).toBe(false);
    expect(holdings.mf()).toEqual([]);
  });

  it('inserts a new holding and updates an existing one by id, then reloads', async () => {
    const { holdings, writes, calls } = create();
    const row = {
      portfolio_id: 'p',
      scheme_code: '100',
      scheme_name: 'Index',
      units: 1,
      invested: 10,
    };
    expect(await holdings.saveMf(row)).toBeNull();
    expect(await holdings.saveMf({ ...row, portfolio_id: 'another' }, 'f')).toBeNull();
    expect(writes()[0].args[0]).toEqual(row);
    expect(writes()[1].args[0]).not.toHaveProperty('portfolio_id');
    expect(writes().map((c) => [c.table, c.op, ...(c.op === 'eq' ? c.args : [])])).toEqual([
      ['mf_holdings', 'insert'],
      ['mf_holdings', 'update'],
      ['mf_holdings', 'eq', 'id', 'f'],
    ]);
    expect(calls.filter((c) => c.table === 'fx_latest').length).toBe(2);
  });

  it('explains a duplicate in words that fit each kind of holding', async () => {
    const duplicate = { code: '23505' };
    const { holdings } = create(
      {},
      {
        mf_holdings: duplicate,
        stock_holdings: duplicate,
        savings_accounts: duplicate,
      },
    );
    const row = {} as never;
    expect(await holdings.saveMf(row)).toBe('This fund and folio are already in that portfolio.');
    expect(await holdings.saveStock(row)).toBe('This stock is already in that portfolio.');
    expect(await holdings.saveSavings(row)).toBe('This bank is already in that portfolio.');
    expect(await holdings.remove('stock_holdings', 's')).toBe('This already exists.');
  });

  it('deletes by id', async () => {
    const { holdings, writes } = create();
    expect(await holdings.remove('savings_accounts', 'b')).toBeNull();
    expect(writes().map((c) => [c.table, c.op, ...c.args])).toEqual([
      ['savings_accounts', 'delete'],
      ['savings_accounts', 'eq', 'id', 'b'],
    ]);
  });
});

describe('MarketService', () => {
  it('loads the latest run of each job', async () => {
    const run = { job: 'fetch_nav', status: 'success' };
    const { market } = create({ job_runs: [run] });
    await market.loadJobRuns();
    expect(market.error()).toBeNull();
    expect(market.lastRuns().fetch_nav).toEqual(run);
    expect(Object.keys(market.lastRuns())).toEqual([
      'fetch_nav',
      'fetch_nps_nav',
      'compute_xirr',
      'fetch_prices',
      'fetch_fa_data',
      'snapshot',
      'backup',
    ]);
  });

  it('shows an error when job runs cannot be read', async () => {
    const { market } = create({}, { job_runs: { code: '42501' } });
    await market.loadJobRuns();
    expect(market.error()).toBe('Could not load job runs.');
    expect(market.loading()).toBe(false);
  });

  it('saves manual overrides the jobs will not overwrite, then reloads the holdings', async () => {
    const { market, writes, calls } = create();
    expect(await market.setStockPrice('US', 'SMPL', 190.5, '2026-11-10')).toBeNull();
    expect(await market.setUsdInr(84.2, '2026-11-10')).toBeNull();
    expect(writes().map((c) => [c.table, ...c.args])).toEqual([
      [
        'stock_price_latest',
        {
          market: 'US',
          symbol: 'SMPL',
          close: 190.5,
          price_date: '2026-11-10',
          source: 'manual',
          is_manual: true,
        },
        { onConflict: 'market,symbol' },
      ],
      [
        'fx_latest',
        { pair: 'USDINR', rate: 84.2, rate_date: '2026-11-10', is_manual: true },
        { onConflict: 'pair' },
      ],
    ]);
    expect(calls.filter((c) => c.table === 'mf_holdings' && c.op === 'select').length).toBe(2);
  });

  it('removes only manual rows, handing the symbol back to the jobs', async () => {
    const { market, writes } = create();
    await market.removeStockOverride('US', 'SMPL');
    await market.removeUsdInrOverride();
    expect(writes().map((c) => [c.table, c.op, ...c.args])).toEqual([
      ['stock_price_latest', 'delete'],
      ['stock_price_latest', 'eq', 'market', 'US'],
      ['stock_price_latest', 'eq', 'symbol', 'SMPL'],
      ['stock_price_latest', 'eq', 'is_manual', true],
      ['fx_latest', 'delete'],
      ['fx_latest', 'eq', 'pair', 'USDINR'],
      ['fx_latest', 'eq', 'is_manual', true],
    ]);
  });

  it('reports a rejected price instead of reloading', async () => {
    const { market, calls } = create({}, { stock_price_latest: { code: '23514' } });
    expect(await market.setStockPrice('US', 'SMPL', -1, '2026-11-10')).toBe(
      'Check the numbers: one of them is not allowed.',
    );
    expect(calls.some((c) => c.table === 'mf_holdings')).toBe(false);
  });

  it('imports reviewed US holdings, and explains when trades got there first', async () => {
    const { holdings, client } = create();
    const row = { symbol: 'SMPL', quantity: 1.5, avg_price: 20, invested: 30 };
    const rpc = vi.fn().mockResolvedValueOnce({ data: 1, error: null });
    Object.assign(client, { rpc });
    expect(await holdings.importUsHoldings('me', [row], ['old'], 250)).toEqual({
      error: null,
      deleted: 1,
    });
    expect(rpc).toHaveBeenCalledWith('import_us_holdings', {
      target_portfolio: 'me',
      holdings: [row],
      delete_ids: ['old'],
      cash: 250,
    });
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PT409' } });
    const refused = await holdings.importUsHoldings('me', [row], [], null);
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('cash');
    expect(refused.error).toContain('now has US trades');
  });

  it('keeps a saved INDmoney sync and the trades apart', async () => {
    const us = { market: 'US', symbol: 'SMPL', portfolio_id: 'p' };
    const { holdings } = create({
      stock_holdings: [{ id: 'in', market: 'IN', symbol: 'SAMPLEIN', portfolio_id: 'p' }],
      v_net_worth_positions: [{ ...us, id: 'synced', quantity: 2, synced: true }],
      v_stock_positions: [{ ...us, id: 'trade', quantity: 1 }],
      v_net_worth_wallets: [{ portfolio_id: 'p', balance: 250 }],
      v_foreign_wallet_balances: [{ portfolio_id: 'p', balance: 300 }],
      us_syncs: [{ portfolio_id: 'p' }],
    });
    await holdings.load();
    expect(holdings.stocks().map(({ id }) => id)).toEqual(['in', 'synced']);
    expect(holdings.stocksFromTrades().map(({ id }) => id)).toEqual(['in', 'trade']);
    expect(holdings.foreignCash(['p']).usd).toBe(250);
    expect(holdings.foreignLedgerCash(['p']).usd).toBe(300);
    expect(holdings.usSyncs()).toHaveLength(1);
  });

  it('saves a sync without inventing unknown cash, and deletes only that portfolio’s', async () => {
    const { holdings, client, writes } = create();
    const row = { symbol: 'SMPL', quantity: 1.5, avg_price: 20, invested: 30 };
    const rpc = vi.fn().mockResolvedValue({ data: '', error: null });
    Object.assign(client, { rpc });
    expect(await holdings.saveUsSync('me', [row], 0)).toBeNull();
    expect(rpc).toHaveBeenCalledWith('save_us_sync', {
      target_portfolio: 'me',
      holdings: [row],
      cash: 0,
    });
    await holdings.saveUsSync('me', [row], null);
    expect(rpc.mock.lastCall?.[1]).not.toHaveProperty('cash');
    await holdings.removeUsSync('me');
    expect(writes().map((c) => [c.table, c.op, ...c.args])).toEqual([
      ['us_syncs', 'delete'],
      ['us_syncs', 'eq', 'portfolio_id', 'me'],
    ]);
  });
});
