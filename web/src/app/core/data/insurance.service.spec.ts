import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { InsuranceService, type InsurancePolicyInput } from './insurance.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

interface Call {
  op: string;
  args: unknown[];
}

/** The insurance_policies query builder: records calls; `error` fails reads and writes. */
function fakeSupabase(rows: unknown[], error: object | null = null) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
  };
  for (const op of ['select', 'order', 'eq', 'insert', 'update', 'delete']) {
    builder[op] = (...args: unknown[]) => {
      calls.push({ op, args });
      return builder;
    };
  }
  return { client: { from: () => builder }, calls };
}

function create(rows: unknown[] = [], error: object | null = null, signedIn = false) {
  const fake = fakeSupabase(rows, error);
  const isSignedIn = signal(signedIn);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: fake.client },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  return {
    insurance: TestBed.inject(InsuranceService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    calls: fake.calls,
  };
}

const fields = {
  policy_type: 'term',
  insurer: 'Sample Life',
  cover_amount: 10_000_000,
  premium: 12_000,
  start_date: '2025-11-10',
} as const;
const row: InsurancePolicyInput = { portfolio_id: 'me', ...fields };

describe('InsuranceService', () => {
  it('loads policies by next premium, then insurer, and marks the data fresh', async () => {
    const { insurance, refresher, calls } = create([{ id: 'a' }]);
    const done = insurance.load();
    expect(insurance.loading()).toBe(true);
    await done;
    expect(insurance.loading()).toBe(false);
    expect(insurance.loaded()).toBe(true);
    expect(insurance.policies()).toEqual([{ id: 'a' }]);
    expect(calls.filter((c) => c.op === 'order').map((c) => c.args[0])).toEqual([
      'next_due_date',
      'insurer',
    ]);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('shows an error and keeps what it had when loading fails', async () => {
    const { insurance } = create([], { code: '500' });
    await insurance.load();
    expect(insurance.error()).toBe('Could not load your insurance policies.');
    expect(insurance.loaded()).toBe(false);
  });

  it('loads on sign-in and forgets it had loaded on sign-out', async () => {
    const { insurance, isSignedIn } = create([{ id: 'a' }], null, true);
    TestBed.tick();
    await vi.waitFor(() => expect(insurance.loaded()).toBe(true));
    isSignedIn.set(false);
    TestBed.tick();
    expect(insurance.loaded()).toBe(false);
  });

  it('adds a new policy, edits one by id and deletes by id, reloading after each', async () => {
    const { insurance, calls } = create();
    expect(await insurance.save(row)).toBeNull();
    expect(await insurance.save(row, 'a')).toBeNull();
    expect(await insurance.remove('a')).toBeNull();
    const writes = calls.filter((c) => !['select', 'order'].includes(c.op));
    expect(writes).toEqual([
      { op: 'insert', args: [row] },
      { op: 'update', args: [fields] },
      { op: 'eq', args: ['id', 'a'] },
      { op: 'delete', args: [] },
      { op: 'eq', args: ['id', 'a'] },
    ]);
    expect(calls.filter((c) => c.op === 'select').length).toBe(3);
  });

  it('saves only the dates of a payment', async () => {
    const { insurance, calls } = create();
    const dates = { next_due_date: '2027-11-10', end_date: null };
    expect(await insurance.setDates('a', dates)).toBeNull();
    expect(calls.slice(0, 2)).toEqual([
      { op: 'update', args: [dates] },
      { op: 'eq', args: ['id', 'a'] },
    ]);
  });

  it('explains a rejected write instead of reloading', async () => {
    const { insurance, calls } = create([], { code: '23514' });
    expect(await insurance.save(row)).toBe('Check the numbers: one of them is not allowed.');
    TestBed.resetTestingModule();
    const other = create([], { code: '42501' });
    expect(await other.insurance.remove('a')).toBe('Could not save. Try again.');
    expect(other.calls.some((c) => c.op === 'select')).toBe(false);
    expect(calls.some((c) => c.op === 'select')).toBe(false);
  });
});
