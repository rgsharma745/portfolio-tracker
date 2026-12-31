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
    localStorage.clear();
  });

  it('remembers the login and portfolio, then goes to Zerodha', async () => {
    const url = 'https://kite.zerodha.com/connect/login?v=3&api_key=k';
    const fetchMock = respond([200, { url, state: 'abc' }]);
    const { service, assign } = setup();
    expect(await service.startLogin('p1')).toBeNull();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ portfolio: 'p1' });
    expect((fetchMock.mock.calls[0][1].headers as Record<string, string>)['Authorization']).toBe(
      'Bearer tok',
    );
    expect(assign).toHaveBeenCalledWith(url);
    expect(service.takePending()).toEqual({ state: 'abc', portfolioId: 'p1' });
    expect(service.takePending()).toBeNull();
  });

  it('refuses a login address that is neither Zerodha nor this site', async () => {
    respond([200, { url: 'https://evil.example/connect/login', state: 'abc' }]);
    const { service, assign } = setup();
    expect(await service.startLogin('p1')).toMatch(/unexpected/);
    expect(assign).not.toHaveBeenCalled();
    expect(service.takePending()).toBeNull();
  });

  it('allows only the callback page on this site', async () => {
    const callback = '/stocks/kite-callback?status=success';
    respond([200, { url: '/settings', state: 'abc' }], [200, { url: callback, state: 'abc' }]);
    const { service, assign } = setup();
    expect(await service.startLogin('p1')).toMatch(/unexpected/);
    expect(assign).not.toHaveBeenCalled();
    expect(await service.startLogin('p1')).toBeNull();
    expect(assign).toHaveBeenCalledWith(callback);
  });

  it('passes on the Worker message, or asks to sign in again', async () => {
    respond([400, { status: 'error', message: 'Choose a portfolio' }], [401, {}]);
    const { service } = setup();
    expect(await service.startLogin('p2')).toBe('Choose a portfolio');
    expect(await service.startLogin('p1')).toMatch(/Sign in again/);
  });

  it('asks to sign in again without a session', async () => {
    const fetchMock = respond();
    const { service } = setup(null);
    expect(await service.fetchHoldings('p1', 't')).toEqual({
      error: 'Sign in again to sync from Zerodha.',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches holdings with the request token', async () => {
    const holdings = [{ tradingsymbol: 'SMPL' }];
    const fetchMock = respond([200, { holdings }], [200, { holdings: 'nope' }]);
    const { service } = setup();
    expect(await service.fetchHoldings('p1', 'req')).toEqual({ holdings });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      portfolio: 'p1',
      request_token: 'req',
    });
    expect(await service.fetchHoldings('p1', 'req')).toEqual({
      error: 'The server returned holdings in an unexpected format.',
    });
  });

  it('ignores a malformed pending login', () => {
    const { service } = setup();
    localStorage.setItem('kite-sync-pending', '{bad');
    expect(service.takePending()).toBeNull();
    localStorage.setItem('kite-sync-pending', JSON.stringify({ state: 1, startedAt: Date.now() }));
    expect(service.takePending()).toBeNull();
    localStorage.setItem('kite-sync-pending', JSON.stringify({ state: 'abc', portfolioId: 'p1' }));
    expect(service.takePending()).toBeNull();
  });

  it('forgets a login after 15 minutes', async () => {
    const url = 'https://kite.zerodha.com/connect/login?v=3&api_key=k';
    respond([200, { url, state: 'abc' }], [200, { url, state: 'abc' }]);
    const { service } = setup();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      await service.startLogin('p1');
      now.mockReturnValue(1_000_000 + 15 * 60_000);
      expect(service.takePending()).toEqual({ state: 'abc', portfolioId: 'p1' });
      now.mockReturnValue(1_000_000);
      await service.startLogin('p1');
      now.mockReturnValue(1_000_001 + 15 * 60_000);
      expect(service.takePending()).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  it('hands holdings over once', () => {
    const { service } = setup();
    const handoff = { portfolioId: 'p1', holdings: [] };
    service.setHandoff(handoff);
    expect(service.takeHandoff()).toBe(handoff);
    expect(service.takeHandoff()).toBeNull();
  });

  it('drops holdings waiting for the preview on sign-out', () => {
    const { service, isSignedIn } = setup('tok', true);
    TestBed.tick();
    service.setHandoff({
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
    await service.recordSync(now);
    expect(service.lastSyncs()).toEqual({ p1: now, a2: earlier });
    expect(upsert).toHaveBeenCalledWith(
      { key: 'stock_sync', value: { p1: now, a2: earlier } },
      { onConflict: 'owner_id,key' },
    );
  });

  it('keeps the sync time in memory when saving it fails', async () => {
    const { service, upsert } = setup();
    upsert.mockRejectedValueOnce(new Error('offline'));
    const now = { at: '2026-12-22T05:00:00.000Z', portfolioId: 'p1', holdings: 1, deleted: 0 };
    await service.recordSync(now);
    expect(service.lastSyncs()).toEqual({ p1: now });
  });
});
