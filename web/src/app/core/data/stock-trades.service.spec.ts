import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { StockTradesService } from './stock-trades.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(rows: unknown[] = [], error: { code: string } | null = null) {
  const ops: string[] = [];
  const builder: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
  };
  for (const op of ['select', 'order', 'range', 'eq', 'insert', 'update', 'upsert', 'delete']) {
    builder[op] = () => {
      ops.push(op);
      return builder;
    };
  }
  return { client: { from: () => builder }, ops };
}

function setup(rows: unknown[] = [], error: { code: string } | null = null, signedIn = false) {
  const fake = fakeSupabase(rows, error);
  const isSignedIn = signal(signedIn);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: fake.client },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  return {
    service: TestBed.inject(StockTradesService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    ops: fake.ops,
  };
}

describe('StockTradesService', () => {
  it('loads trades and marks data fresh', async () => {
    const { service, refresher } = setup([{ id: 't1' }]);
    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.entries()).toEqual([{ id: 't1' }]);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('loads nothing until a page uses it, then reloads on every refresh', async () => {
    const { service, refresher, ops } = setup([{ id: 't1' }], null, true);
    TestBed.tick();
    expect(ops).toEqual([]);
    service.use();
    TestBed.tick();
    await vi.waitFor(() => expect(service.loaded()).toBe(true));
    const before = ops.length;
    refresher.refresh();
    TestBed.tick();
    await vi.waitFor(() => expect(ops.length).toBeGreaterThan(before));
  });

  it('reads every page, past the API row limit', async () => {
    const all = Array.from({ length: 1201 }, (_, i) => ({ id: `t${i}` }));
    const ranges: number[][] = [];
    const builder: Record<string, unknown> = {
      range: (from: number, to: number) => {
        ranges.push([from, to]);
        return Promise.resolve({ data: all.slice(from, to + 1), error: null });
      },
    };
    for (const op of ['select', 'order']) builder[op] = () => builder;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SUPABASE,
          useValue: {
            from: (table: string) =>
              table === 'stock_trades' ? builder : fakeSupabase().client.from(),
          },
        },
        { provide: AuthService, useValue: { isSignedIn: signal(false) } },
      ],
    });
    const service = TestBed.inject(StockTradesService);
    await service.load();
    expect(service.entries()).toEqual(all);
    expect(ranges).toEqual([
      [0, 499],
      [500, 999],
      [1000, 1499],
    ]);
  });

  it('sets error on load failure and resets on sign-out', async () => {
    const { service } = setup([], { code: '500' });
    await service.load();
    expect(service.error()).toBe('Could not load your stock trades.');

    TestBed.resetTestingModule();
    const signed = setup([], null, true);
    signed.service.use();
    TestBed.tick();
    await vi.waitFor(() => expect(signed.service.loaded()).toBe(true));
    signed.isSignedIn.set(false);
    TestBed.tick();
    expect(signed.service.loaded()).toBe(false);
  });

  it('clears loaded rows on sign-out', async () => {
    const { service, isSignedIn } = setup([{ id: 't1' }], null, true);
    service.use();
    TestBed.tick();
    await vi.waitFor(() => expect(service.entries()).toEqual([{ id: 't1' }]));
    isSignedIn.set(false);
    TestBed.tick();
    expect(service.entries()).toEqual([]);
    expect(service.loaded()).toBe(false);
  });

  it('drops a load that finishes after sign-out', async () => {
    let respond: (value: unknown) => void = () => undefined;
    const response = new Promise((resolve) => (respond = resolve));
    const builder: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => response.then(resolve),
    };
    for (const op of ['select', 'order', 'range']) builder[op] = () => builder;
    const isSignedIn = signal(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: { from: () => builder } },
        { provide: AuthService, useValue: { isSignedIn } },
      ],
    });
    const service = TestBed.inject(StockTradesService);
    service.use();
    TestBed.tick();
    isSignedIn.set(false);
    TestBed.tick();
    respond({ data: [{ id: 't1' }], error: null });
    await vi.waitFor(() => expect(service.loading()).toBe(false));
    expect(service.entries()).toEqual([]);
    expect(service.loaded()).toBe(false);
  });

  it('saves, updates, and removes trades', async () => {
    const { service, ops } = setup();
    const row = {
      portfolio_id: 'p1',
      symbol: 'SAMPLEIN',
      entry_date: '2026-11-01',
      side: 'buy',
      quantity: 10,
      price: 500,
    };
    expect(await service.save(row)).toBeNull();
    expect(await service.save(row, 't1')).toBeNull();
    expect(await service.remove('t1')).toBeNull();
    expect(ops).toContain('insert');
    expect(ops).toContain('update');
    expect(ops).toContain('delete');
  });

  it('imports many rows in a single write', async () => {
    const { service, ops } = setup();
    const row = {
      id: 't1',
      portfolio_id: 'p1',
      symbol: 'SAMPLEIN',
      entry_date: '2026-11-01',
      side: 'buy',
      quantity: 10,
      price: 500,
    };
    expect(await service.importMany([row, { ...row, id: 't2' }])).toBeNull();
    expect(ops.filter((op) => op === 'upsert')).toHaveLength(1);

    TestBed.resetTestingModule();
    const failing = setup([], { code: '500' });
    expect(await failing.service.importMany([row])).toBe('Could not save. Try again.');
  });

  it('loads, saves and removes symbol mappings', async () => {
    const row = { trade_symbol: 'OLDCO', holding_symbol: 'NEWCO' };
    const { service, ops } = setup([{ id: 'm1', ...row }]);
    expect(await service.saveMapping(row)).toBeNull();
    expect(service.symbolMap()).toEqual(new Map([['OLDCO', 'NEWCO']]));
    expect(await service.saveMapping(row, 'm1')).toBeNull();
    expect(await service.removeMapping('m1')).toBeNull();
    expect(ops).toEqual(expect.arrayContaining(['insert', 'update', 'delete']));

    TestBed.resetTestingModule();
    const taken = setup([], { code: '23505' });
    expect(await taken.service.saveMapping(row)).toBe('This trade symbol is already mapped.');
  });

  it('returns write error message on failure', async () => {
    const { service } = setup([], { code: '500' });
    expect(await service.remove('t1')).toBe('Could not save. Try again.');
  });
});
