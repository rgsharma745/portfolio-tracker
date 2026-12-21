import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { DividendsService } from './dividends.service';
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
    service: TestBed.inject(DividendsService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    ops: fake.ops,
  };
}

describe('DividendsService', () => {
  it('loads dividends and marks data fresh', async () => {
    const { service, refresher } = setup([{ id: 'd1' }]);
    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.entries()).toEqual([{ id: 'd1' }]);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets error on load failure and resets on sign-out', async () => {
    const { service } = setup([], { code: '500' });
    await service.load();
    expect(service.error()).toBe('Could not load your dividends.');

    TestBed.resetTestingModule();
    const signed = setup([], null, true);
    TestBed.tick();
    await vi.waitFor(() => expect(signed.service.loaded()).toBe(true));
    signed.isSignedIn.set(false);
    TestBed.tick();
    expect(signed.service.loaded()).toBe(false);
  });

  it('clears loaded rows on sign-out', async () => {
    const { service, isSignedIn } = setup([{ id: 'd1' }], null, true);
    TestBed.tick();
    await vi.waitFor(() => expect(service.entries()).toEqual([{ id: 'd1' }]));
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
    for (const op of ['select', 'order']) builder[op] = () => builder;
    const isSignedIn = signal(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: { from: () => builder } },
        { provide: AuthService, useValue: { isSignedIn } },
      ],
    });
    const service = TestBed.inject(DividendsService);
    TestBed.tick();
    isSignedIn.set(false);
    TestBed.tick();
    respond({ data: [{ id: 'd1' }], error: null });
    await vi.waitFor(() => expect(service.loading()).toBe(false));
    expect(service.entries()).toEqual([]);
    expect(service.loaded()).toBe(false);
  });

  it('saves, updates, and removes dividends', async () => {
    const { service, ops } = setup();
    const row = {
      portfolio_id: 'p1',
      market: 'IN',
      symbol: 'SAMPLEIN',
      paid_on: '2026-11-01',
      amount_inr: 500,
    };
    expect(await service.save(row)).toBeNull();
    expect(await service.save(row, 'd1')).toBeNull();
    expect(await service.remove('d1')).toBeNull();
    expect(ops).toContain('insert');
    expect(ops).toContain('update');
    expect(ops).toContain('delete');
  });

  it('returns write error message on failure', async () => {
    const { service } = setup([], { code: '500' });
    expect(await service.remove('d1')).toBe('Could not save. Try again.');
  });
});
