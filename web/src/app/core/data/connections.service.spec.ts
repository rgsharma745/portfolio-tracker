import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { CamsService } from './cams.service';
import { ConnectionsService } from './connections.service';
import { KiteService } from './kite.service';
import { SUPABASE } from './supabase.client';

const ROWS: Record<string, object[]> = {
  kite_accounts: [{ id: 'k', account: 'a1' }],
  cams_investors: [
    { id: 'c', investor: 'a1', pan_secret_id: 'secret-row' },
    { id: 'd', investor: 'a2', pan_secret_id: null },
  ],
};

function create(options: { readError?: object; writeError?: object; signedIn?: boolean } = {}) {
  const deleted: unknown[] = [];
  const from = vi.fn((table: string) => ({
    select: () => ({
      order: () =>
        Promise.resolve(
          options.readError
            ? { data: null, error: options.readError }
            : { data: ROWS[table], error: null },
        ),
    }),
    delete: () => ({
      eq: (...args: unknown[]) => {
        deleted.push([table, ...args]);
        return Promise.resolve({ error: options.writeError ?? null });
      },
    }),
  }));
  const rpc = vi.fn().mockResolvedValue({ error: options.writeError ?? null });
  const kite = { loadAccounts: vi.fn().mockResolvedValue(undefined) };
  const cams = { loadInvestors: vi.fn().mockResolvedValue(undefined) };
  const isSignedIn = signal(options.signedIn ?? false);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: { from, rpc } },
      { provide: AuthService, useValue: { isSignedIn } },
      { provide: KiteService, useValue: kite },
      { provide: CamsService, useValue: cams },
    ],
  });
  return { service: TestBed.inject(ConnectionsService), rpc, kite, cams, deleted, isSignedIn };
}

const KITE = { p_account: 'a1', p_label: 'Sample', p_api_key: 'key', p_api_secret: 'secret' };

describe('ConnectionsService', () => {
  it('loads both lists and says only whether a PAN is saved', async () => {
    const { service } = create();
    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.kiteAccounts()).toEqual([{ id: 'k', account: 'a1' }]);
    expect(service.camsInvestors()).toEqual([
      { id: 'c', investor: 'a1', hasPan: true },
      { id: 'd', investor: 'a2', hasPan: false },
    ]);
  });

  it('shows an error when loading fails', async () => {
    const { service } = create({ readError: { code: '500' } });
    await service.load();
    expect(service.error()).toBe('Could not load your connections.');
    expect(service.loaded()).toBe(false);
  });

  it('loads on sign-in and clears everything on sign-out', async () => {
    const { service, isSignedIn } = create({ signedIn: true });
    TestBed.tick();
    await vi.waitFor(() => expect(service.loaded()).toBe(true));
    isSignedIn.set(false);
    TestBed.tick();
    expect(service.loaded()).toBe(false);
    expect(service.kiteAccounts()).toEqual([]);
    expect(service.camsInvestors()).toEqual([]);
  });

  it('refreshes the choices of the matching sync after a write', async () => {
    const { service, rpc, kite, cams, deleted } = create();
    expect(await service.saveKite(KITE)).toBeNull();
    expect(rpc).toHaveBeenCalledWith('save_kite_account', KITE);
    expect(await service.removeKite('k')).toBeNull();
    expect(kite.loadAccounts).toHaveBeenCalledTimes(2);
    expect(cams.loadInvestors).not.toHaveBeenCalled();
    expect(await service.removeCams('c')).toBeNull();
    expect(cams.loadInvestors).toHaveBeenCalledOnce();
    expect(deleted).toEqual([
      ['kite_accounts', 'id', 'k'],
      ['cams_investors', 'id', 'c'],
    ]);
  });

  it.each([
    [{ code: '23505' }, 'This ID is already used.'],
    [{ code: '22023', message: 'Enter the API secret' }, 'Enter the API secret.'],
    [{ code: 'XX000', message: 'internal detail' }, 'Could not save. Try again.'],
  ])('explains a refused write (%o)', async (writeError, message) => {
    const { service, kite } = create({ writeError });
    expect(await service.saveKite(KITE)).toBe(message);
    expect(kite.loadAccounts).not.toHaveBeenCalled();
  });
});
