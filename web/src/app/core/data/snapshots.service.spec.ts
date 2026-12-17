import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { SnapshotsService } from './snapshots.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(rows: unknown[] = [], error: object | null = null) {
  const builder: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
  };
  for (const op of ['select', 'order', 'range']) {
    builder[op] = () => builder;
  }
  return { from: () => builder };
}

describe('SnapshotsService', () => {
  it('loads snapshots on sign-in and clears loaded on sign-out', async () => {
    const isSignedIn = signal(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fakeSupabase([{ id: 's1' }]) },
        { provide: AuthService, useValue: { isSignedIn } },
      ],
    });
    const service = TestBed.inject(SnapshotsService);
    TestBed.tick();
    await vi.waitFor(() => expect(service.loaded()).toBe(true));
    expect(service.snapshots()).toEqual([{ id: 's1' }]);

    isSignedIn.set(false);
    TestBed.tick();
    expect(service.loaded()).toBe(false);
  });

  it('sets error when loading fails', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: SUPABASE, useValue: fakeSupabase([], { code: '500' }) },
        { provide: AuthService, useValue: { isSignedIn: signal(false) } },
      ],
    });
    const service = TestBed.inject(SnapshotsService);
    await service.load();
    expect(service.error()).toBe('Could not load the history.');
    expect(service.loaded()).toBe(false);
  });
});
