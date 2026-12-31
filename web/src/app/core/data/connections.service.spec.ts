import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { ConnectionsService } from './connections.service';
import { PortfolioService } from './portfolio.service';
import { SUPABASE } from './supabase.client';

const ROWS: Record<string, object[]> = {
  kite_accounts: [{ id: 'k', portfolio_id: 'p1' }],
  cams_investors: [
    { id: 'c', portfolio_id: 'p1', pan_secret_id: 'secret-row' },
    { id: 'd', portfolio_id: 'p2', pan_secret_id: null },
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
  const isSignedIn = signal(options.signedIn ?? false);
  const scope = signal<string | null>(null);
  const active = signal([
    { id: 'p2', name: 'Wife' },
    { id: 'p1', name: 'Me' },
  ]);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: { from, rpc } },
      { provide: AuthService, useValue: { isSignedIn } },
      { provide: PortfolioService, useValue: { active, scope } },
    ],
  });
  const service = TestBed.inject(ConnectionsService);
  return { service, rpc, from, deleted, isSignedIn, active, scope };
}

const KITE = { p_portfolio: 'p1', p_api_key: 'key', p_api_secret: 'secret' };

describe('ConnectionsService', () => {
  it('loads both lists and says only whether a PAN is saved', async () => {
    const { service } = create();
    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.kiteAccounts()).toEqual([{ id: 'k', portfolio_id: 'p1' }]);
    expect(service.camsInvestors()).toEqual([
      { id: 'c', portfolio_id: 'p1', hasPan: true },
      { id: 'd', portfolio_id: 'p2', hasPan: false },
    ]);
  });

  it('offers the connected, active portfolios in the selected scope', async () => {
    const { service, active, scope } = create();
    await service.load();
    const me = { label: 'Me', value: 'p1' };
    const wife = { label: 'Wife', value: 'p2' };
    expect(service.kitePortfolios()).toEqual([me]);
    expect(service.camsPortfolios()).toEqual([wife, me]);
    scope.set('p2');
    expect(service.kitePortfolios()).toEqual([]);
    expect(service.camsPortfolios()).toEqual([wife]);
    scope.set(null);
    active.set([{ id: 'p1', name: 'Me' }]);
    expect(service.camsPortfolios()).toEqual([me]);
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

  it('reads the connections again after a write', async () => {
    const { service, rpc, deleted } = create();
    expect(await service.saveKite(KITE)).toBeNull();
    expect(rpc).toHaveBeenCalledWith('save_kite_account', KITE);
    expect(await service.removeKite('k')).toBeNull();
    expect(await service.removeCams('c')).toBeNull();
    expect(service.kiteAccounts()).toHaveLength(1);
    expect(deleted).toEqual([
      ['kite_accounts', 'id', 'k'],
      ['cams_investors', 'id', 'c'],
    ]);
  });

  it.each([
    [{ code: '22023', message: 'Enter the API secret' }, 'Enter the API secret.'],
    [{ code: 'XX000', message: 'internal detail' }, 'Could not save. Try again.'],
  ])('explains a refused write (%o)', async (writeError, message) => {
    const { service, from } = create({ writeError });
    expect(await service.saveKite(KITE)).toBe(message);
    expect(from).not.toHaveBeenCalled();
  });
});
