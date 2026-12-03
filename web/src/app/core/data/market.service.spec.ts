import { TestBed } from '@angular/core/testing';
import { HoldingsService } from './holdings.service';
import { MarketService } from './market.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(error: { code: string } | null = null) {
  const ops: { table: string; op: string }[] = [];
  const builder = (table: string) => {
    const res = { data: error ? null : { id: `${table}-1`, job: 'fetch_nav' }, error };
    const b: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => resolve(res),
    };
    for (const op of ['select', 'eq', 'order', 'limit', 'maybeSingle', 'upsert', 'delete']) {
      b[op] = () => {
        ops.push({ table, op });
        return b;
      };
    }
    return b;
  };
  return { client: { from: (table: string) => builder(table) }, ops };
}

describe('MarketService', () => {
  it('loads latest job runs and sets error on failure', async () => {
    const fake = fakeSupabase();
    const holdings = { load: vi.fn(() => Promise.resolve()) };
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fake.client },
        { provide: HoldingsService, useValue: holdings },
      ],
    });
    const market = TestBed.inject(MarketService);
    await market.loadJobRuns();
    expect(market.lastRuns().fetch_nav).toBeDefined();
    expect(market.error()).toBeNull();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fakeSupabase({ code: '500' }).client },
        { provide: HoldingsService, useValue: holdings },
      ],
    });
    const failing = TestBed.inject(MarketService);
    await failing.loadJobRuns();
    expect(failing.error()).toBe('Could not load job runs.');
  });

  it('sets and removes manual stock and FX overrides, reloading holdings on success', async () => {
    const fake = fakeSupabase();
    const holdings = { load: vi.fn(() => Promise.resolve()) };
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fake.client },
        { provide: HoldingsService, useValue: holdings },
      ],
    });
    const market = TestBed.inject(MarketService);
    const refresher = TestBed.inject(RefreshService);
    const startTick = refresher.tick();

    expect(await market.setStockPrice('US', 'SMPL', 100, '2026-12-01')).toBeNull();
    expect(await market.setUsdInr(85.5, '2026-12-01')).toBeNull();
    expect(await market.removeStockOverride('US', 'SMPL')).toBeNull();
    expect(await market.removeUsdInrOverride()).toBeNull();
    expect(holdings.load).toHaveBeenCalledTimes(4);
    expect(refresher.tick()).toBeGreaterThan(startTick);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fakeSupabase({ code: '500' }).client },
        { provide: HoldingsService, useValue: holdings },
      ],
    });
    const failing = TestBed.inject(MarketService);
    expect(await failing.setUsdInr(85.5, '2026-12-01')).toBe('Could not save. Try again.');
  });
});
