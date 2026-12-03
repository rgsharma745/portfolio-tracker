import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { MfTransactionsService } from './mf-transactions.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(count: number, error: object | null = null) {
  const builder: Record<string, unknown> = {};
  for (const op of ['select', 'order']) {
    builder[op] = () => builder;
  }
  builder['range'] = (from: number, to: number) => {
    if (error) return Promise.resolve({ data: null, error });
    const size = to - from + 1;
    const len = Math.min(size, Math.max(0, count - from));
    return Promise.resolve({
      data: Array.from({ length: len }, (_, i) => ({ id: `t-${from + i}` })),
      error: null,
    });
  };
  return { from: () => builder };
}

describe('MfTransactionsService', () => {
  it('paginates through batches and marks data fresh', async () => {
    const isSignedIn = signal(false);
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fakeSupabase(1001) },
        { provide: AuthService, useValue: { isSignedIn } },
      ],
    });
    const service = TestBed.inject(MfTransactionsService);
    const refresher = TestBed.inject(RefreshService);

    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.transactions()).toHaveLength(1001);
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets error when loading fails and tracks sign-in/out', async () => {
    const isSignedIn = signal(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fakeSupabase(0, { code: '500' }) },
        { provide: AuthService, useValue: { isSignedIn } },
      ],
    });
    const service = TestBed.inject(MfTransactionsService);
    TestBed.tick();
    await vi.waitFor(() =>
      expect(service.error()).toBe('Could not load your mutual fund transactions.'),
    );
    expect(service.loading()).toBe(false);

    isSignedIn.set(false);
    TestBed.tick();
    expect(service.loaded()).toBe(false);
  });
});
