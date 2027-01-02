import { TestBed } from '@angular/core/testing';
import { DataCheckService } from './data-check.service';
import { SUPABASE } from './supabase.client';

type Rows = Record<string, unknown[]>;

/** Every table answers with its rows; `failing` answers with an error instead. */
function fakeSupabase(rows: Rows, failing?: string) {
  return {
    from: (table: string) => {
      const result =
        table === failing
          ? { data: null, error: { message: 'boom' } }
          : {
              data: table === 'job_runs' ? (rows[table]?.[0] ?? null) : (rows[table] ?? []),
              error: null,
            };
      const builder = {
        select: () => builder,
        eq: () => builder,
        gt: () => builder,
        is: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: () => Promise.resolve(result),
        then: (resolve: (v: unknown) => void) => resolve(result),
      };
      return builder;
    },
  };
}

function create(rows: Rows, failing?: string): DataCheckService {
  TestBed.configureTestingModule({
    providers: [{ provide: SUPABASE, useValue: fakeSupabase(rows, failing) }],
  });
  return TestBed.inject(DataCheckService);
}

describe('DataCheckService', () => {
  it('reports a fund whose scheme code has no NAV', async () => {
    const service = create({
      portfolios: [{ id: 'p', name: 'Me', is_active: true }],
      mf_holdings: [{ id: 'f', scheme_name: 'Index Fund', scheme_code: '999', portfolio_id: 'p' }],
      mf_nav_latest: [{ scheme_code: '100' }],
    });
    const done = service.load();
    expect(service.loading()).toBe(true);
    await done;
    expect(service.loading()).toBe(false);
    expect(service.error()).toBeNull();
    expect(service.problems().length).toBeGreaterThan(0);
    expect(JSON.stringify(service.problems())).toContain('Index Fund');
  });

  it('finds nothing when every holding is priced', async () => {
    const service = create({
      portfolios: [{ id: 'p', name: 'Me', is_active: true }],
      mf_holdings: [{ id: 'f', scheme_name: 'Index Fund', scheme_code: '100', portfolio_id: 'p' }],
      mf_nav_latest: [{ scheme_code: '100' }],
      job_runs: [{ message: 'ok' }],
    });
    await service.load();
    expect(service.problems()).toEqual([]);
  });

  it('shows an error, not an empty "all good", when a query fails', async () => {
    const service = create({}, 'v_net_worth_positions');
    await service.load();
    expect(service.error()).toBe('Could not run the data check.');
    expect(service.problems()).toEqual([]);
    expect(service.loading()).toBe(false);
  });

  it('maps unpriced equity, espp, nps, and stock rows with grant and offering labels', async () => {
    const service = create({
      portfolios: [{ id: 'p', name: 'Me', is_active: true }],
      v_net_worth_positions: [{ id: 's1', symbol: 'SMPL', market: 'US', portfolio_id: 'p' }],
      stock_price_latest: [{ market: 'IN', symbol: 'OTHER' }],
      v_equity_lots: [
        { id: 'l1', portfolio_id: 'p', grant_id: 'g1', current_price: null },
        { id: 'l2', portfolio_id: 'p', grant_id: 'missing', current_price: 10 },
      ],
      equity_grants: [{ id: 'g1', label: '2024 Options' }],
      v_espp_lots: [
        { id: 'e1', portfolio_id: 'p', offering_id: 'off1', current_price: null },
        { id: 'e2', portfolio_id: 'p', offering_id: 'missing', current_price: 10 },
      ],
      espp_offerings: [{ id: 'off1', label: 'H1 2026' }],
      nps_holdings: [
        {
          id: 'n1',
          account: 'Tier I',
          scheme_name: 'Scheme E',
          scheme_code: 'SM1',
          units: 10,
          portfolio_id: 'p',
        },
      ],
      nps_nav_latest: [{ scheme_code: 'SM2' }],
      credit_cards: [
        { id: 'c1', name: 'Card', bill_day: null, due_day: 5, portfolio_id: 'p', is_active: true },
      ],
    });
    await service.load();
    const text = JSON.stringify(service.problems());
    expect(text).toContain('2024 Options');
    expect(text).toContain('Employee equity lot');
    expect(text).toContain('H1 2026');
    expect(text).toContain('ESPP lot');
    expect(text).toContain('SMPL');
  });
});
