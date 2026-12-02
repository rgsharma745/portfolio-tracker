import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { EquityService } from './equity.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(
  options: {
    readError?: boolean;
    writeError?: { code: string; message: string } | null;
    pageRows?: number;
  } = {},
) {
  const rpcCalls: { fn: string; args: unknown }[] = [];
  const tableOps: { table: string; op: string; args: unknown }[] = [];

  const builder = (table: string) => {
    const rowCount = options.pageRows ?? 1;
    const result = {
      data: options.readError
        ? null
        : Array.from({ length: rowCount }, (_, i) => ({ id: `${table}-${i}` })),
      error: options.writeError ?? (options.readError ? { code: '500', message: 'fail' } : null),
    };
    const b: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => resolve(result),
    };
    for (const op of ['select', 'order', 'range', 'upsert', 'delete', 'eq']) {
      b[op] = (...args: unknown[]) => {
        tableOps.push({ table, op, args });
        if (op === 'range') {
          const [from, to] = args as [number, number];
          const size = to - from + 1;
          const remaining = Math.max(0, rowCount - from);
          const sliceLen = Math.min(size, remaining);
          return Promise.resolve({
            data: options.readError
              ? null
              : Array.from({ length: sliceLen }, (_, i) => ({ id: `${table}-${from + i}` })),
            error: options.readError ? { code: '500', message: 'fail' } : null,
          });
        }
        return b;
      };
    }
    return b;
  };

  return {
    client: {
      from: (table: string) => builder(table),
      rpc: (fn: string, args: unknown) => {
        rpcCalls.push({ fn, args });
        return Promise.resolve({ error: options.writeError ?? null });
      },
    },
    rpcCalls,
    tableOps,
  };
}

function setup(options: Parameters<typeof fakeSupabase>[0] = {}, signedIn = false) {
  const fake = fakeSupabase(options);
  const isSignedIn = signal(signedIn);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: fake.client },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  return {
    service: TestBed.inject(EquityService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    ...fake,
  };
}

describe('EquityService', () => {
  it('loads lots and full ledger with pagination and marks data fresh', async () => {
    const { service, refresher } = setup({ pageRows: 501 });
    await service.loadLots();
    expect(service.lotsLoaded()).toBe(true);
    expect(service.lots()).toHaveLength(501);
    expect(service.lotsError()).toBeNull();

    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.ledger().securities).toHaveLength(501);
    expect(service.error()).toBeNull();
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets errors when loading lots or ledger fails', async () => {
    const { service } = setup({ readError: true });
    await service.loadLots();
    expect(service.lotsError()).toBe('Could not load RSU/ESOP and ESPP holdings.');
    expect(service.lotsLoaded()).toBe(false);

    await service.load();
    expect(service.error()).toBe('Could not load the RSU/ESOP and ESPP ledgers.');
    expect(service.loaded()).toBe(false);
  });

  it('loads lots on sign-in and clears state on sign-out', async () => {
    const { service, isSignedIn } = setup({}, true);
    TestBed.tick();
    await vi.waitFor(() => expect(service.lotsLoaded()).toBe(true));

    isSignedIn.set(false);
    TestBed.tick();
    expect(service.lotsLoaded()).toBe(false);
    expect(service.loaded()).toBe(false);
    expect(service.lots()).toEqual([]);
  });

  it('saves records, saves sales, and removes records or sales', async () => {
    const { service, rpcCalls, tableOps } = setup();
    expect(
      await service.save(
        {
          table: 'equity_securities',
          row: {
            name: 'Sample',
            market: 'US',
            currency: 'USD',
            symbol: 'SMPL',
            private_price: null,
            private_price_date: null,
          },
        },
        'sec1',
      ),
    ).toBeNull();
    expect(tableOps.some((c) => c.table === 'equity_securities' && c.op === 'upsert')).toBe(true);

    expect(
      await service.saveSale({
        p_id: 's1',
        p_portfolio: 'p1',
        p_security: 'sec1',
        p_sold_on: '2026-08-01',
        p_currency: 'USD',
        p_fx: 85,
        p_price: 20,
        p_brokerage: 0,
        p_other_fees: 0,
        p_lots: [],
      }),
    ).toBeNull();
    expect(rpcCalls[0].fn).toBe('save_equity_sale');

    expect(await service.remove('equity_sales', 's1', 'p1')).toBeNull();
    expect(rpcCalls[1].fn).toBe('delete_equity_sale');

    expect(await service.remove('equity_grants', 'g1', 'p1')).toBeNull();
    expect(tableOps.some((c) => c.table === 'equity_grants' && c.op === 'delete')).toBe(true);
  });

  it('maps P0001, 23503, and generic write errors', async () => {
    const s1 = setup({ writeError: { code: 'P0001', message: 'Not enough shares.' } });
    expect(await s1.service.remove('equity_grants', 'g1', 'p1')).toBe('Not enough shares.');

    TestBed.resetTestingModule();
    const s2 = setup({ writeError: { code: '23503', message: 'fk' } });
    expect(await s2.service.remove('equity_grants', 'g1', 'p1')).toBe(
      'Remove linked records before deleting this entry.',
    );

    TestBed.resetTestingModule();
    const s3 = setup({ writeError: { code: '500', message: 'boom' } });
    expect(await s3.service.remove('equity_grants', 'g1', 'p1')).toBe('Could not save. Try again.');
  });
});
