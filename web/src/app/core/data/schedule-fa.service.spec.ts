import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { ScheduleFaService } from './schedule-fa.service';
import { SUPABASE } from './supabase.client';

type Rows = Record<string, unknown[] | null>;

/** Answers each table with its rows, paged as the API does; null rows mean a failed read. */
function setup(tables: Rows, writeError: { code: string } | null = null) {
  const writes: unknown[][] = [];
  const from = (table: string) => {
    const builder: Record<string, unknown> = {
      range: (start: number, end: number) => {
        const rows = tables[table];
        return Promise.resolve(
          rows === null
            ? { data: null, error: { code: '500' } }
            : { data: (rows ?? []).slice(start, end + 1), error: null },
        );
      },
      upsert: (...args: unknown[]) => {
        writes.push([table, 'upsert', ...args]);
        return Promise.resolve({ error: writeError });
      },
      update: (row: unknown) => ({
        eq: (...args: unknown[]) => {
          writes.push([table, 'update', row, ...args]);
          return Promise.resolve({ error: writeError });
        },
      }),
    };
    for (const op of ['select', 'order', 'eq', 'in']) builder[op] = () => builder;
    return builder;
  };
  const isSignedIn = signal(true);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: { from } },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  return { service: TestBed.inject(ScheduleFaService), isSignedIn, writes };
}

const DETAILS = {
  name: 'Sample Networks',
  country_name: null,
  country_code: null,
  address: '1 Sample Street',
  zip_code: null,
  entity_nature: null,
};

describe('ScheduleFaService', () => {
  it('loads every page and the shapes the calculation reads', async () => {
    const trades = Array.from({ length: 501 }, (_, i) => ({ symbol: 'SMPL', side: 'sell', i }));
    const { service } = setup({
      foreign_trades: trades,
      foreign_wallet_movements: [
        { portfolio_id: 'p', symbol: 'SMPL', entry_date: '2025-07-01', gross_amount: 2 },
        { portfolio_id: 'p', symbol: null, entry_date: '2025-07-01', gross_amount: 2 },
      ],
      foreign_companies: [{ symbol: 'SMPL', ...DETAILS }],
    });
    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.ledger().trades).toHaveLength(501);
    expect(service.ledger().walletDividends).toEqual([
      { portfolio_id: 'p', symbol: 'SMPL', paidOn: '2025-07-01', gross: 2 },
    ]);
    expect(service.ledger().companies.get('SMPL')?.name).toBe('Sample Networks');
  });

  it('reports a failed read of the ledgers or the prices', async () => {
    const { service } = setup({ fa_rates: null, fa_prices: null });
    await service.load();
    expect(service.loaded()).toBe(false);
    expect(service.error()).toBe('Could not load the data for Schedule FA.');
    await service.loadPrices(2025);
    expect(service.prices()).toBeNull();
    expect(service.error()).toBe('Could not load the prices for Schedule FA.');
  });

  it('keeps only the prices asked for last, and nothing after sign-out', async () => {
    const { service, isSignedIn } = setup({ fa_prices: [{ symbol: 'SMPL' }] });
    await Promise.all([service.loadPrices(2024), service.loadPrices(2025)]);
    expect(service.prices()).toEqual({ year: 2025, rows: [{ symbol: 'SMPL' }] });
    isSignedIn.set(false);
    TestBed.tick();
    expect(service.prices()).toBeNull();
  });

  it('saves broker details by ticker, and never renames an employer', async () => {
    const { service, writes } = setup({});
    expect(await service.saveDetails({ kind: 'ticker', symbol: 'SMPL' }, DETAILS)).toBeNull();
    expect(await service.saveDetails({ kind: 'employer', id: 'e1' }, DETAILS)).toBeNull();
    const { name, ...entity } = DETAILS;
    expect(writes).toEqual([
      [
        'foreign_companies',
        'upsert',
        { symbol: 'SMPL', name, ...entity },
        { onConflict: 'owner_id,symbol' },
      ],
      ['equity_securities', 'update', entity, 'id', 'e1'],
    ]);
  });

  it('returns a message when a save fails', async () => {
    const { service } = setup({}, { code: '500' });
    expect(await service.saveDetails({ kind: 'employer', id: 'e1' }, DETAILS)).toEqual(
      expect.any(String),
    );
  });
});
