import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { PfService } from './pf.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(rows: unknown[] = [], error: { code: string } | null = null) {
  const calls: { table: string; op: string }[] = [];
  const builder = (table: string) => {
    const b: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
    };
    for (const op of ['select', 'order', 'eq', 'insert', 'update', 'delete']) {
      b[op] = () => {
        calls.push({ table, op });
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
    pf: TestBed.inject(PfService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    calls: fake.calls,
  };
}

describe('PfService', () => {
  it('loads entries and companies and marks data fresh', async () => {
    const { pf, refresher } = setup([{ id: '1' }]);
    await pf.load();
    expect(pf.loaded()).toBe(true);
    expect(pf.entries()).toEqual([{ id: '1' }]);
    expect(pf.companies()).toEqual([{ id: '1' }]);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets an error when loading fails', async () => {
    const { pf } = setup([], { code: '500' });
    await pf.load();
    expect(pf.error()).toBe('Could not load your PF.');
    expect(pf.loaded()).toBe(false);
  });

  it('loads on sign-in and clears loaded on sign-out', async () => {
    const { pf, isSignedIn } = setup([], null, true);
    TestBed.tick();
    await vi.waitFor(() => expect(pf.loaded()).toBe(true));
    isSignedIn.set(false);
    TestBed.tick();
    expect(pf.loaded()).toBe(false);
  });

  it('saves and removes entries and companies', async () => {
    const { pf, calls } = setup();
    const entry = {
      portfolio_id: 'p1',
      company: 'Sample Co',
      contribution_type: 'contribution',
      wage_month: 'Nov',
      wage_year: 2026,
      transaction_date: '2026-12-01',
      employee_amount: 1000,
      employer_amount: 1000,
      pension_amount: 500,
    };
    expect(await pf.save(entry)).toBeNull();
    expect(await pf.save(entry, 'e1')).toBeNull();
    expect(await pf.remove('e1')).toBeNull();
    expect(
      await pf.saveCompany({ portfolio_id: 'p1', company: 'Sample Co', start_date: '2025-01-01' }),
    ).toBeNull();
    expect(
      await pf.saveCompany(
        { portfolio_id: 'p1', company: 'Sample Co', start_date: '2025-01-01' },
        'c1',
      ),
    ).toBeNull();
    expect(calls.some((c) => c.table === 'pf_entries' && c.op === 'delete')).toBe(true);
    expect(calls.some((c) => c.table === 'pf_companies' && c.op === 'update')).toBe(true);
  });

  it('returns specific duplicate messages on 23505', async () => {
    const { pf } = setup([], { code: '23505' });
    expect(
      await pf.save({
        portfolio_id: 'p1',
        company: 'Sample Co',
        contribution_type: 'interest',
        wage_month: null,
        wage_year: null,
        transaction_date: '2026-03-31',
        employee_amount: 5000,
        employer_amount: 0,
        pension_amount: 0,
      }),
    ).toBe('Interest for this company and financial year is already entered.');

    expect(
      await pf.save({
        portfolio_id: 'p1',
        company: 'Sample Co',
        contribution_type: 'contribution',
        wage_month: 'Nov',
        wage_year: 2026,
        transaction_date: '2026-12-01',
        employee_amount: 1000,
        employer_amount: 1000,
        pension_amount: 500,
      }),
    ).toBe('This company already has a contribution for that wage month.');

    expect(
      await pf.saveCompany({ portfolio_id: 'p1', company: 'Sample Co', start_date: '2025-01-01' }),
    ).toBe('This company is already added to that portfolio.');
  });
});
