import { TestBed } from '@angular/core/testing';
import { EXPORT_TABLES, ExportService } from './export.service';
import { SUPABASE } from './supabase.client';

function query<T>(result: T) {
  const promise = Promise.resolve(result);
  return Object.assign(promise, { order: () => ({ range: () => promise }) });
}

describe('ExportService', () => {
  it('exports all non-equity tables and equity rpc ledger', async () => {
    const client = {
      from: (table: string) => ({
        select: () => query({ data: [{ table }], error: null }),
      }),
      rpc: () =>
        Promise.resolve({
          data: {
            equity_securities: [{ id: 'sec1' }],
            equity_grants: [],
            equity_schedule: [],
            equity_events: [],
            espp_wallets: [],
            espp_offerings: [],
            espp_wallet_entries: [],
            espp_purchases: [],
            equity_sales: [],
            equity_sale_lots: [],
          },
          error: null,
        }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: SUPABASE, useValue: client }] });
    const service = TestBed.inject(ExportService);

    const out = await service.exportAll(new Date('2026-12-01T00:00:00.000Z'));
    expect(out?.exported_at).toBe('2026-12-01T00:00:00.000Z');
    expect(Object.keys(out?.tables ?? {})).toHaveLength(EXPORT_TABLES.length);
    expect(out?.tables.equity_securities).toEqual([{ id: 'sec1' }]);
  });

  it('reads every page of a table, keeping exact amounts as text', async () => {
    const rows = Array.from({ length: 1200 }, (_, id) => ({ id }));
    const selected: Record<string, string> = {};
    const client = {
      from: (table: string) => ({
        select: (columns: string) => {
          selected[table] = columns;
          return {
            order: () => ({
              range: (from: number, to: number) =>
                Promise.resolve({
                  data: table === 'mf_transactions' ? rows.slice(from, to + 1) : [],
                  error: null,
                }),
            }),
          };
        },
      }),
      rpc: () => Promise.resolve({ data: {}, error: null }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: SUPABASE, useValue: client }] });

    const out = await TestBed.inject(ExportService).exportAll();
    expect(out?.tables.mf_transactions).toEqual(rows);
    expect(selected['mf_transactions']).toBe('*');
    expect(selected['foreign_trades']).toContain('amount::text');
  });

  it('returns null when a later page fails', async () => {
    const page = Array.from({ length: 500 }, (_, id) => ({ id }));
    const client = {
      from: () => ({
        select: () => ({
          order: () => ({
            range: (from: number) =>
              Promise.resolve(
                from === 0 ? { data: page, error: null } : { data: null, error: { code: '500' } },
              ),
          }),
        }),
      }),
      rpc: () => Promise.resolve({ data: {}, error: null }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: SUPABASE, useValue: client }] });
    expect(await TestBed.inject(ExportService).exportAll()).toBeNull();
  });

  it('returns null when rpc or any table query fails', async () => {
    const client = {
      from: () => ({ select: () => query({ data: null, error: { code: '500' } }) }),
      rpc: () => Promise.resolve({ data: null, error: { code: '500' } }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: SUPABASE, useValue: client }] });
    const service = TestBed.inject(ExportService);

    expect(await service.exportAll()).toBeNull();
  });
});
