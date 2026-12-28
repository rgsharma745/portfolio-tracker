import { DOCUMENT } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { KiteService } from './kite.service';
import { SUPABASE } from './supabase.client';

function respond(...answers: [number, unknown][]) {
  const fetchMock = vi.fn();
  for (const [status, body] of answers) {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function setup(token: string | null = 'tok', signedIn = false, stored: unknown = null) {
  const assign = vi.fn();
  const isSignedIn = signal(signedIn);
  const upsert = vi.fn(() => Promise.resolve({ error: null }));
  const eq = vi.fn(() => ({
    maybeSingle: () => Promise.resolve({ data: stored === null ? null : { value: stored } }),
  }));
  const from = vi.fn(() => ({ select: () => ({ eq }), upsert }));
  const location = {
    href: 'https://app.example.test/stocks',
    origin: 'https://app.example.test',
    assign,
  };
  TestBed.configureTestingModule({
    providers: [
      {
        provide: SUPABASE,
        useValue: {
          auth: {
            getSession: () =>
              Promise.resolve({ data: { session: token ? { access_token: token } : null } }),
          },
          from,
        },
      },
      { provide: AuthService, useValue: { isSignedIn } },
      { provide: DOCUMENT, useValue: { location } },
    ],
  });
  return { service: TestBed.inject(KiteService), assign, from, eq, upsert, isSignedIn };
}

describe('KiteService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('loads the configured accounts with the bearer token', async () => {
    const fetchMock = respond([200, { accounts: [{ id: 'a1', label: 'First' }, { id: 2 }, null] }]);
    const { service } = setup();
    await service.loadAccounts();
    expect(service.accounts()).toEqual([{ id: 'a1', label: 'First' }]);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/kite/accounts');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
  });

  it('lists no accounts when the Worker refuses or cannot be reached', async () => {
    respond([503, { status: 'error', message: 'Kite sync is not set up' }]);
    const { service } = setup();
    await service.loadAccounts();
    expect(service.accounts()).toEqual([]);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await service.loadAccounts();
    expect(service.accounts()).toEqual([]);
  });

  it('shares a load already in flight', async () => {
    const fetchMock = respond([200, { accounts: [{ id: 'a1', label: 'First' }] }]);
    const { service } = setup();
    await Promise.all([service.loadAccounts(), service.loadAccounts()]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(service.accounts()).toHaveLength(1);
  });

  it('loads accounts on sign-in', async () => {
    const fetchMock = respond([200, { accounts: [{ id: 'a1', label: 'First' }] }]);
    setup('tok', true);
    TestBed.tick();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  });

  it('remembers the login and portfolio, then goes to Zerodha', async () => {
    const url = 'https://kite.zerodha.com/connect/login?v=3&api_key=k';
    const fetchMock = respond([200, { url, state: 'abc' }]);
    const { service, assign } = setup();
    expect(await service.startLogin('a1', 'p1')).toBeNull();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ account: 'a1' });
    expect(assign).toHaveBeenCalledWith(url);
    expect(service.rememberedPortfolio('a1')).toBe('p1');
    expect(service.takePending()).toEqual({ state: 'abc', account: 'a1', portfolioId: 'p1' });
    expect(service.takePending()).toBeNull();
  });

  it('refuses a login address that is neither Zerodha nor this site', async () => {
    respond([200, { url: 'https://evil.example/connect/login', state: 'abc' }]);
    const { service, assign } = setup();
    expect(await service.startLogin('a1', 'p1')).toMatch(/unexpected/);
    expect(assign).not.toHaveBeenCalled();
    expect(service.takePending()).toBeNull();
  });

  it('allows only the callback page on this site', async () => {
    const callback = '/stocks/kite-callback?status=success';
    respond([200, { url: '/settings', state: 'abc' }], [200, { url: callback, state: 'abc' }]);
    const { service, assign } = setup();
    expect(await service.startLogin('a1', 'p1')).toMatch(/unexpected/);
    expect(assign).not.toHaveBeenCalled();
    expect(await service.startLogin('a1', 'p1')).toBeNull();
    expect(assign).toHaveBeenCalledWith(callback);
  });

  it('passes on the Worker message, or asks to sign in again', async () => {
    respond([400, { status: 'error', message: 'Unknown Zerodha account' }], [401, {}]);
    const { service } = setup();
    expect(await service.startLogin('zz', 'p1')).toBe('Unknown Zerodha account');
    expect(await service.startLogin('a1', 'p1')).toMatch(/Sign in again/);
  });

  it('asks to sign in again without a session', async () => {
    const fetchMock = respond();
    const { service } = setup(null);
    expect(await service.fetchHoldings('a1', 't')).toEqual({
      error: 'Sign in again to sync from Zerodha.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches holdings with the request token', async () => {
    const holdings = [{ tradingsymbol: 'SMPL' }];
    const fetchMock = respond([200, { holdings }], [200, { holdings: 'nope' }]);
    const { service } = setup();
    expect(await service.fetchHoldings('a1', 'req')).toEqual({ holdings });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      account: 'a1',
      request_token: 'req',
    });
    expect(await service.fetchHoldings('a1', 'req')).toEqual({
      error: 'The server returned holdings in an unexpected format.',
    });
  });

  it('ignores a malformed pending login', () => {
    const { service } = setup();
    sessionStorage.setItem('kite-sync-pending', '{bad');
    expect(service.takePending()).toBeNull();
    sessionStorage.setItem('kite-sync-pending', JSON.stringify({ state: 1 }));
    expect(service.takePending()).toBeNull();
  });

  it('hands holdings over once', () => {
    const { service } = setup();
    const handoff = { account: { id: 'a1', label: 'First' }, portfolioId: 'p1', holdings: [] };
    service.setHandoff(handoff);
    expect(service.takeHandoff()).toBe(handoff);
    expect(service.takeHandoff()).toBeNull();
  });

  it('drops holdings waiting for the preview on sign-out', () => {
    respond([200, { accounts: [] }]);
    const { service, isSignedIn } = setup('tok', true);
    TestBed.tick();
    service.setHandoff({
      account: { id: 'a1', label: 'First' },
      portfolioId: 'p1',
      holdings: [],
    });
    isSignedIn.set(false);
    TestBed.tick();
    expect(service.takeHandoff()).toBeNull();
  });

  it('loads the last syncs from settings and records a new one', async () => {
    const earlier = { at: '2026-12-20T04:30:00.000Z', portfolioId: 'p2', holdings: 5, deleted: 0 };
    const { service, from, eq, upsert } = setup('tok', false, { a2: earlier });
    await service.loadLastSyncs();
    expect(from).toHaveBeenCalledWith('settings');
    expect(eq).toHaveBeenCalledWith('key', 'stock_sync');
    expect(service.lastSyncs()).toEqual({ a2: earlier });

    const now = { at: '2026-12-22T05:00:00.000Z', portfolioId: 'p1', holdings: 42, deleted: 1 };
    await service.recordSync('a1', now);
    expect(service.lastSyncs()).toEqual({ a1: now, a2: earlier });
    expect(upsert).toHaveBeenCalledWith(
      { key: 'stock_sync', value: { a1: now, a2: earlier } },
      { onConflict: 'owner_id,key' },
    );
  });

  it('keeps the sync time in memory when saving it fails', async () => {
    const { service, upsert } = setup();
    upsert.mockRejectedValueOnce(new Error('offline'));
    const now = { at: '2026-12-22T05:00:00.000Z', portfolioId: 'p1', holdings: 1, deleted: 0 };
    await service.recordSync('a1', now);
    expect(service.lastSyncs()).toEqual({ a1: now });
  });
});
