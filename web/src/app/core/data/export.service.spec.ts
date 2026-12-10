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
