import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import {
  InsuranceService,
  type InsurancePolicy,
  type InsurancePolicyInput,
} from './insurance.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

interface Call {
  op: string;
  args: unknown[];
}

/** The query builder: records calls; `error` fails reads and writes. */
function fakeSupabase(rows: unknown[], error: object | null = null) {
  const calls: Call[] = [];
  /** Everything fits on the first page; later ones are empty. */
  const pageRows = () => {
    const last = calls.filter((c) => c.op === 'range').at(-1);
    return last && last.args[0] !== 0 ? [] : rows;
  };
  const builder: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => {
      resolve({ data: error ? null : pageRows(), error });
    },
  };
  for (const op of ['select', 'order', 'range', 'eq', 'insert', 'update', 'delete']) {
    builder[op] = (...args: unknown[]) => {
      calls.push({ op, args });
      return builder;
    };
  }
  const client = {
    from: () => builder,
    rpc: (...args: unknown[]) => {
      calls.push({ op: 'rpc', args });
      return Promise.resolve({ data: error ? null : 'pay1', error });
    },
  };
  return { client, calls };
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

const READS = ['select', 'order', 'range'];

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
      'paid_on',
      'id',
    ]);
    expect(insurance.payments()).toEqual([{ id: 'a' }]);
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
    const writes = calls.filter((c) => !READS.includes(c.op));
    expect(writes).toEqual([
      { op: 'insert', args: [row] },
      { op: 'update', args: [fields] },
      { op: 'eq', args: ['id', 'a'] },
      { op: 'delete', args: [] },
      { op: 'eq', args: ['id', 'a'] },
    ]);
    // Policies and payments, after each of the three writes
    expect(calls.filter((c) => c.op === 'select').length).toBe(6);
  });

  const policy = { id: 'a', premium: 12_000, next_due_date: '2026-11-10' } as InsurancePolicy;

  it('pays the premium that is due with its new dates, and undoes that payment', async () => {
    const { insurance, calls } = create();
    const dates = { next_due_date: '2027-11-10', end_date: null };
    expect(
      await insurance.payPremium(policy, { paid_on: '2026-11-08', amount: 12_100 }, dates),
    ).toEqual({
      error: null,
      paymentId: 'pay1',
    });
    expect(await insurance.undoPremium('pay1', '2030-11-10')).toBeNull();
    expect(calls.filter((c) => c.op === 'rpc').map((c) => c.args)).toEqual([
      [
        'pay_insurance_premium',
        {
          p_policy: 'a',
          p_due: '2026-11-10',
          p_paid_on: '2026-11-08',
          p_amount: 12_100,
          p_next_due: '2027-11-10',
          p_end: undefined,
        },
      ],
      ['undo_insurance_premium', { p_payment: 'pay1', p_end: '2030-11-10' }],
    ]);
  });

  it('says why a premium could not be paid', async () => {
    const dates = { next_due_date: null, end_date: null };
    const pay = (error: object | null, p = policy) => {
      TestBed.resetTestingModule();
      return create([], error).insurance.payPremium(
        p,
        { paid_on: '2026-11-08', amount: 12_100 },
        dates,
      );
    };
    const stale = { code: 'P0001', message: 'This premium is no longer due. Refresh the page.' };
    expect((await pay(stale)).error).toBe(stale.message);
    expect((await pay({ code: '23505' })).error).toMatch(/^This premium is already in the/);
    expect((await pay(null, { ...policy, next_due_date: null })).error).toBe('No premium is due.');
  });

  it('adds, corrects and deletes payments', async () => {
    const { insurance, calls } = create();
    const payment = { policy_id: 'a', paid_on: '2025-11-10', amount: 11_000 };
    const change = { paid_on: '2025-11-09', amount: 11_500, due_date: '2025-11-10' };
    expect(await insurance.addPayments([payment])).toBeNull();
    expect(await insurance.updatePayment('x', change)).toBeNull();
    expect(await insurance.removePayment('x')).toBeNull();
    expect(calls.filter((c) => !READS.includes(c.op))).toEqual([
      { op: 'insert', args: [[payment]] },
      { op: 'update', args: [change] },
      { op: 'eq', args: ['id', 'x'] },
      { op: 'delete', args: [] },
      { op: 'eq', args: ['id', 'x'] },
    ]);
  });

  it('says when a premium already has a payment', async () => {
    const { insurance } = create([], { code: '23505' });
    const one = { policy_id: 'a', paid_on: '2025-11-10', amount: 1, due_date: '2025-11-10' };
    expect(await insurance.addPayments([one])).toMatch(/^Another payment/);
    expect(await insurance.updatePayment('x', one)).toMatch(/^Another payment/);
    expect(await insurance.addPayments([one, one])).toMatch(/^One of these/);
  });

  it('reads payments past the first page', async () => {
    const { insurance, calls } = create(Array.from({ length: 500 }, () => ({ id: 'p' })));
    await insurance.load();
    expect(calls.filter((c) => c.op === 'range').map((c) => c.args)).toEqual([
      [0, 499],
      [500, 999],
    ]);
    expect(insurance.payments()).toHaveLength(500);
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
