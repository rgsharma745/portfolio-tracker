import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { NpsService } from './nps.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(rows: unknown[] = [], error: { code: string } | null = null) {
  const calls: { table: string; op: string; args: unknown[] }[] = [];
  const builder = (table: string) => {
    const b: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
    };
    for (const op of ['select', 'order', 'eq', 'insert', 'update', 'delete']) {
      b[op] = (...args: unknown[]) => {
        calls.push({ table, op, args });
        return b;
      };
    }
    return b;
  };
  return { client: { from: (table: string) => builder(table) }, calls };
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
    nps: TestBed.inject(NpsService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    calls: fake.calls,
  };
}

describe('NpsService', () => {
  it('loads holdings, contributions, navs, and xirr rows', async () => {
    const { nps, refresher } = setup([{ id: '1' }]);
    await nps.load();
    expect(nps.loaded()).toBe(true);
    expect(nps.holdings()).toEqual([{ id: '1' }]);
    expect(nps.contributions()).toEqual([{ id: '1' }]);
    expect(nps.navs()).toEqual([{ id: '1' }]);
    expect(nps.xirrRows()).toEqual([{ id: '1' }]);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets an error when loading fails', async () => {
    const { nps } = setup([], { code: '500' });
    await nps.load();
    expect(nps.error()).toBe('Could not load your NPS.');
    expect(nps.loaded()).toBe(false);
  });

  it('loads on sign-in and clears loaded on sign-out', async () => {
    const { nps, isSignedIn } = setup([], null, true);
    TestBed.tick();
    await vi.waitFor(() => expect(nps.loaded()).toBe(true));
    isSignedIn.set(false);
    TestBed.tick();
    expect(nps.loaded()).toBe(false);
  });

  it('saves, updates units, and removes holdings and contributions', async () => {
    const { nps, calls } = setup();
    expect(
      await nps.saveHolding({
        portfolio_id: 'p1',
        account: 'Tier I',
        scheme_class: 'E',
        scheme_code: 'SM001',
        scheme_name: 'Scheme E',
        units: 10,
        units_as_of: '2026-11-01',
      }),
    ).toBeNull();
    expect(
      await nps.saveHolding(
        {
          portfolio_id: 'p1',
          account: 'Tier I',
          scheme_class: 'E',
          scheme_code: 'SM001',
          scheme_name: 'Scheme E',
          units: 12,
          units_as_of: '2026-11-02',
        },
        'h1',
      ),
    ).toBeNull();
    expect(await nps.updateUnits([{ id: 'h1', units: 15 }], '2026-11-03')).toBeNull();
    expect(await nps.removeHolding('h1')).toBeNull();
    expect(
      await nps.saveContribution({
        portfolio_id: 'p1',
        account: 'Tier I',
        contribution_date: '2026-11-01',
        contributor: 'self',
        amount: 5000,
      }),
    ).toBeNull();
    expect(
      await nps.saveContribution(
        {
          portfolio_id: 'p1',
          account: 'Tier I',
          contribution_date: '2026-11-01',
          contributor: 'self',
          amount: 6000,
        },
        'c1',
      ),
    ).toBeNull();
    expect(await nps.removeContribution('c1')).toBeNull();
    expect(calls.some((c) => c.table === 'nps_holdings' && c.op === 'delete')).toBe(true);
    expect(calls.some((c) => c.table === 'nps_contributions' && c.op === 'delete')).toBe(true);
  });

  it('returns duplicate error message on 23505', async () => {
    const { nps } = setup([], { code: '23505' });
    const msg = await nps.saveHolding({
      portfolio_id: 'p1',
      account: 'Tier I',
      scheme_class: 'E',
      scheme_code: 'SM001',
      scheme_name: 'Scheme E',
      units: 10,
      units_as_of: '2026-11-01',
    });
    expect(msg).toBe('This account already has a scheme of that class.');
  });
});
