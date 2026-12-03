import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { PpfService } from './ppf.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(rows: unknown[] = [], error: { code: string } | null = null) {
  const ops: string[] = [];
  const builder: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
  };
  for (const op of ['select', 'order', 'eq', 'insert', 'update', 'delete']) {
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
    ppf: TestBed.inject(PpfService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    ops: fake.ops,
  };
}

describe('PpfService', () => {
  it('loads entries and marks data fresh', async () => {
    const { ppf, refresher } = setup([{ id: '1' }]);
    await ppf.load();
    expect(ppf.loaded()).toBe(true);
    expect(ppf.entries()).toEqual([{ id: '1' }]);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets error on load failure and resets on sign-out', async () => {
    const { ppf } = setup([], { code: '500' });
    await ppf.load();
    expect(ppf.error()).toBe('Could not load your PPF.');

    TestBed.resetTestingModule();
    const signed = setup([], null, true);
    TestBed.tick();
    await vi.waitFor(() => expect(signed.ppf.loaded()).toBe(true));
    signed.isSignedIn.set(false);
    TestBed.tick();
    expect(signed.ppf.loaded()).toBe(false);
  });

  it('saves, updates, removes, and maps duplicate interest error', async () => {
    const { ppf, ops } = setup();
    const row = {
      portfolio_id: 'p1',
      account: 'SBI PPF',
      entry_type: 'deposit',
      entry_date: '2026-11-01',
      amount: 10000,
    };
    expect(await ppf.save(row)).toBeNull();
    expect(await ppf.save(row, 'e1')).toBeNull();
    expect(await ppf.remove('e1')).toBeNull();
    expect(ops).toContain('insert');
    expect(ops).toContain('update');
    expect(ops).toContain('delete');

    TestBed.resetTestingModule();
    const dup = setup([], { code: '23505' });
    expect(await dup.ppf.save(row)).toBe(
      'Interest for this account and financial year is already entered.',
    );
  });
});
