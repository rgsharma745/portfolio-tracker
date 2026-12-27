import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import {
  CAMS_COOLDOWN_MS,
  CAMS_POLL_MS,
  CAMS_RUN_LIMIT_MS,
  CamsService,
  CamsSync,
  camsInProgress,
  camsNextAllowed,
  camsNextSync,
} from './cams.service';
import { HoldingsService } from './holdings.service';
import { MfTransactionsService } from './mf-transactions.service';
import { SUPABASE } from './supabase.client';

const sync = (values: Partial<CamsSync> = {}): CamsSync => ({
  id: 's1',
  investor: 'a1',
  portfolio_id: 'me',
  request_id: 'r1',
  runner: 'github',
  from_date: '2025-01-01',
  to_date: '2026-11-04',
  status: 'waiting',
  message: null,
  started_at: new Date().toISOString(),
  ...values,
});

function setup(options: { token?: string | null; signedIn?: boolean; rows?: CamsSync[] } = {}) {
  const { token = 'tok', signedIn = false, rows = [] } = options;
  const isSignedIn = signal(signedIn);
  const db = {
    rows,
    settings: null as unknown,
    preview: { data: null as unknown, error: null as unknown },
    rpc: { data: 0 as number | null, error: null as { code?: string; message?: string } | null },
  };
  const order = vi.fn(() => Promise.resolve({ data: db.rows, error: null }));
  const maybeSingle = vi.fn(() => Promise.resolve(db.preview));
  const eq = vi.fn(() => ({ eq, maybeSingle }));
  const setting = vi.fn(() => ({
    maybeSingle: () => Promise.resolve({ data: db.settings ? { value: db.settings } : null }),
  }));
  const from = (table: string) => ({
    select: () => (table === 'settings' ? { eq: setting } : { order, eq }),
  });
  const rpc = vi.fn(() => Promise.resolve(db.rpc));
  const holdings = { load: vi.fn(() => Promise.resolve()) };
  const transactions = { load: vi.fn(() => Promise.resolve()) };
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
          rpc,
        },
      },
      { provide: AuthService, useValue: { isSignedIn } },
      { provide: HoldingsService, useValue: holdings },
      { provide: MfTransactionsService, useValue: transactions },
    ],
  });
  const service = TestBed.inject(CamsService);
  return { service, db, order, eq, setting, rpc, holdings, transactions, isSignedIn };
}

function respond(status: number, body: unknown) {
  const mock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
  vi.stubGlobal('fetch', mock);
  return mock;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('CamsService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('loads investors and syncs on sign-in and clears them on sign-out', async () => {
    respond(200, { investors: [{ id: 'a1', label: 'First' }, { id: 2 }, null] });
    const { service, isSignedIn } = setup({ signedIn: true, rows: [sync()] });
    TestBed.tick();
    await flush();
    expect(service.investors()).toEqual([{ id: 'a1', label: 'First' }]);
    expect(service.syncs()).toHaveLength(1);
    isSignedIn.set(false);
    TestBed.tick();
    expect(service.investors()).toEqual([]);
    expect(service.syncs()).toEqual([]);
  });

  it('reads the last imports from settings, as Kite does', async () => {
    respond(200, { investors: [] });
    const { service, db, setting, isSignedIn } = setup({ signedIn: true });
    const last = { at: '2026-12-22T05:00:00.000Z', portfolioId: 'me' };
    db.settings = { a1: last };
    TestBed.tick();
    await flush();
    expect(setting).toHaveBeenCalledWith('key', 'mf_sync');
    expect(service.lastSyncs()).toEqual({ a1: last });
    isSignedIn.set(false);
    TestBed.tick();
    expect(service.lastSyncs()).toEqual({});
  });

  it('lists nobody when the Worker refuses', async () => {
    respond(503, { message: 'CAMS sync is not set up' });
    const { service } = setup();
    await service.loadInvestors();
    expect(service.investors()).toEqual([]);
  });

  it('re-reads while a sync is running, and stops when it is ready', async () => {
    respond(200, { investors: [] });
    const { db, order } = setup({ signedIn: true, rows: [sync()] });
    TestBed.tick();
    await flush();
    TestBed.tick();
    expect(order).toHaveBeenCalledTimes(1);
    db.rows = [sync({ status: 'ready' })];
    await vi.advanceTimersByTimeAsync(CAMS_POLL_MS);
    expect(order).toHaveBeenCalledTimes(2);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(CAMS_POLL_MS * 3);
    expect(order).toHaveBeenCalledTimes(2);
  });

  it('does not re-read while the page is hidden', async () => {
    respond(200, { investors: [] });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { order } = setup({ signedIn: true, rows: [sync()] });
    TestBed.tick();
    await flush();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(CAMS_POLL_MS * 2);
    expect(order).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it('awaits a statement the owner requests, with its own dates', async () => {
    const mock = respond(202, { status: 'started' });
    const { service } = setup();
    const dates = ['2025-01-01', '2025-06-30'] as const;
    expect(await service.awaitStatement('a1', 'me', ...dates, 'server')).toBeNull();
    const [path, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/cams/await');
    expect(JSON.parse(String(init.body))).toEqual({
      investor: 'a1',
      portfolio: 'me',
      from_date: '2025-01-01',
      to_date: '2025-06-30',
      runner: 'server',
    });
  });

  it('holds a manual sync back only while another is in progress', () => {
    const now = Date.now();
    const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    expect(camsNextSync(sync({ status: 'failed', started_at: at(1) }), now, 'manual')).toBeNull();
    expect(camsNextSync(sync({ started_at: at(14) }), now, 'manual')).toBe(at(-1));
    expect(camsNextSync(sync({ started_at: at(16) }), now, 'manual')).toBeNull();
    expect(camsNextSync(sync({ status: 'failed', started_at: at(1) }), now, 'automatic')).toBe(
      at(-29),
    );
  });

  it('starts a sync with the bearer token and shows the queued row', async () => {
    const fetchMock = respond(202, { status: 'started' });
    const { service } = setup({ rows: [sync({ status: 'queued' })] });
    expect(await service.start('a1', 'me', '2025-01-01', 'server')).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/cams/sync');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
    expect(JSON.parse(String(init.body))).toEqual({
      investor: 'a1',
      portfolio: 'me',
      from_date: '2025-01-01',
      runner: 'server',
    });
    expect(service.syncs()[0].status).toBe('queued');
  });

  it('explains the cooldown, a Worker error, a missing session and a lost connection', async () => {
    const { service } = setup();
    respond(429, { status: 'cooldown', nextAllowedAt: '2099-01-01T10:30:00Z' });
    expect(await service.check('a1')).toMatch(
      /synced recently\. Try again after \d+:\d{2} [AP]M\./,
    );
    respond(502, { message: 'Could not confirm that GitHub started the sync.' });
    expect(await service.check('a1')).toBe('Could not confirm that GitHub started the sync.');
    respond(401, {});
    expect(await service.check('a1')).toBe('Sign in again to sync from CAMS.');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await service.check('a1')).toBe('Could not reach the server. Try again.');
  });

  it('does not call the Worker without a session', async () => {
    const fetchMock = respond(202, {});
    const { service } = setup({ token: null });
    expect(await service.start('a1', 'me', '2025-01-01', 'server')).toBe(
      'Sign in again to sync from CAMS.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loads the preview of the exact request shown', async () => {
    const { service, db, eq } = setup();
    db.preview = { data: { preview: { transactions: [], holdings: [] } }, error: null };
    expect(await service.loadPreview(sync())).toEqual({
      preview: { transactions: 0, holdings: [] },
    });
    expect(eq.mock.calls).toEqual([
      ['id', 's1'],
      ['request_id', 'r1'],
    ]);
  });

  it('says why a preview cannot be shown', async () => {
    const { service, db } = setup();
    expect(await service.loadPreview(sync())).toEqual({
      error: 'This statement is no longer waiting for review.',
    });
    db.preview = { data: { preview: { holdings: 'x' } }, error: null };
    expect(await service.loadPreview(sync())).toEqual({
      error: 'The statement could not be read. Sync again.',
    });
    db.preview = { data: null, error: { code: '500' } };
    expect(await service.loadPreview(sync())).toEqual({
      error: 'Could not load the statement. Try again.',
    });
  });

  it('imports by id only, then reloads holdings and transactions', async () => {
    const { service, db, rpc, holdings, transactions } = setup();
    db.rpc = { data: 3, error: null };
    expect(await service.importSync(sync())).toEqual({ error: null, imported: 3 });
    expect(rpc).toHaveBeenCalledWith('import_cams_sync', { p_sync: 's1', p_request: 'r1' });
    expect(holdings.load).toHaveBeenCalledOnce();
    expect(transactions.load).toHaveBeenCalledOnce();
  });

  it.each([
    ['22023', 'Holdings changed since this preview. Sync again.'],
    ['23505', /already belong to another portfolio/],
    ['XX000', /Nothing was changed/],
  ])('explains a refused import (%s)', async (code, expected) => {
    const { service, db, holdings } = setup();
    db.rpc = {
      data: null,
      error: { code, message: 'Holdings changed since this preview. Sync again' },
    };
    const { error } = await service.importSync(sync());
    expect(error).toMatch(expected);
    expect(holdings.load).not.toHaveBeenCalled();
  });
});

describe('CAMS sync times', () => {
  const at = Date.parse('2026-11-04T10:00:00Z');
  const row = (status: string) => sync({ status, started_at: '2026-11-04T10:00:00+00:00' });

  it('allows another run after 30 minutes', () => {
    expect(camsNextAllowed(row('failed'), at)).toBe('2026-11-04T10:30:00.000Z');
    expect(camsNextAllowed(row('failed'), at + CAMS_COOLDOWN_MS)).toBeNull();
  });

  it('counts a sync as running only within the job time limit', () => {
    expect(camsInProgress(row('waiting'), at)).toBe(true);
    expect(camsInProgress(row('ready'), at)).toBe(false);
    expect(camsInProgress(row('requesting'), at + CAMS_RUN_LIMIT_MS)).toBe(false);
  });
});
