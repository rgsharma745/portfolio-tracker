import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CamsEnv, handleCams, parseInvestors } from './cams';

const NEXT = '2099-01-01T10:30:00+00:00';
const PORTFOLIO = '11111111-2222-4333-8444-555555555555';
const ENV: CamsEnv = {
  SUPABASE_URL: 'https://db.example.test/',
  SUPABASE_ANON_KEY: 'anon-key',
  GITHUB_REPO: 'owner/repo',
  GITHUB_TOKEN: 'gh-token',
  CAMS_INVESTORS: JSON.stringify([
    { id: 'a1', label: 'First', pan: 'never-returned' },
    { id: 'a2', label: 'Second' },
  ]),
};
const SYNC = { investor: 'a2', portfolio: PORTFOLIO, from_date: '2025-01-01', runner: 'github' };

function req(route: string, body?: unknown, init: RequestInit = {}): Request {
  return new Request(`https://app.example.test/api/cams/${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer user-token' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...init,
  });
}

const respond = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });

interface Answers {
  user?: () => Response;
  claim?: () => Response;
  dispatch?: () => Response;
  saved?: () => Response;
}

/** A fetch stub for Supabase and GitHub, recording each call. */
function stub(answers: Answers = {}) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (url === 'https://db.example.test/auth/v1/user') {
      return (answers.user ?? respond(200, { id: 'owner' }))();
    }
    if (url.startsWith('https://db.example.test/rest/v1/cams_investors?')) {
      return (answers.saved ?? respond(200, []))();
    }
    if (url.startsWith('https://db.example.test/rest/v1/rpc/')) {
      return (answers.claim ?? respond(200, [{ claimed: true, next_allowed_at: NEXT }]))();
    }
    if (url === 'https://api.github.com/repos/owner/repo/actions/workflows/cams.yml/dispatches') {
      return (answers.dispatch ?? (() => new Response(null, { status: 204 })))();
    }
    throw new Error(`unexpected ${url}`);
  });
}

const urls = (f: ReturnType<typeof stub>) => f.mock.calls.map(([u]) => String(u));

describe('handleCams', () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('refuses unknown routes, wrong methods and a missing token before any call', async () => {
    const f = stub();
    expect((await handleCams(req('other'), ENV, f)).status).toBe(404);
    expect((await handleCams(req('sync'), ENV, f)).status).toBe(405);
    expect((await handleCams(req('investors', {}), ENV, f)).status).toBe(405);
    expect((await handleCams(req('investors', undefined, { headers: {} }), ENV, f)).status).toBe(
      401,
    );
    expect(f).not.toHaveBeenCalled();
  });

  it('lists ids and labels only', async () => {
    const resp = await handleCams(req('investors'), ENV, stub());
    expect(await resp.json()).toEqual({
      investors: [
        { id: 'a1', label: 'First' },
        { id: 'a2', label: 'Second' },
      ],
    });
  });

  it('lists nobody when the variable is unset', async () => {
    const resp = await handleCams(req('investors'), { ...ENV, CAMS_INVESTORS: undefined }, stub());
    expect(await resp.json()).toEqual({ investors: [] });
  });

  it('uses the investors saved in the app instead of the old variable', async () => {
    const saved = respond(200, [{ id: 'b1', label: 'Saved' }]);
    const list = stub({ saved });
    const resp = await handleCams(req('investors'), ENV, list);
    expect(await resp.json()).toEqual({ investors: [{ id: 'b1', label: 'Saved' }] });
    const [url, init] = list.mock.calls[1];
    expect(String(url)).toContain('select=id:investor,label');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer user-token');
    expect((await handleCams(req('sync', SYNC), ENV, stub({ saved }))).status).toBe(400);
    const body = { ...SYNC, investor: 'b1' };
    expect((await handleCams(req('sync', body), ENV, stub({ saved }))).status).toBe(202);
  });

  it('falls back only before the migration, never when the read fails', async () => {
    const old = await handleCams(req('investors'), ENV, stub({ saved: respond(404, {}) }));
    expect(((await old.json()) as { investors: unknown[] }).investors).toHaveLength(2);
    const failed = await handleCams(req('investors'), ENV, stub({ saved: respond(500, {}) }));
    expect(failed.status).toBe(502);
  });

  it('answers 401 for a rejected session and 502 when it cannot be checked', async () => {
    const expired = stub({ user: respond(403, {}) });
    expect((await handleCams(req('sync', SYNC), ENV, expired)).status).toBe(401);
    expect(expired).toHaveBeenCalledOnce();
    const down = stub({ user: respond(500, {}) });
    expect((await handleCams(req('investors'), ENV, down)).status).toBe(502);
  });

  it('queues the sync with the owner token, then starts the workflow', async () => {
    const f = stub();
    const resp = await handleCams(req('sync', SYNC), ENV, f);
    expect(resp.status).toBe(202);
    expect(await resp.json()).toEqual({ status: 'started', nextAllowedAt: NEXT });
    const [url, init] = f.mock.calls[2];
    expect(url).toBe('https://db.example.test/rest/v1/rpc/request_cams_sync');
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer user-token');
    expect(JSON.parse(String(init?.body))).toEqual({
      p_investor: 'a2',
      p_runner: 'github',
      p_portfolio: PORTFOLIO,
      p_from_date: '2025-01-01',
    });
    expect(urls(f)[3]).toContain('/workflows/cams.yml/dispatches');
  });

  it('awaits a statement requested by hand, on GitHub or the server', async () => {
    const f = stub();
    const body = { ...SYNC, to_date: '2025-06-30' };
    expect((await handleCams(req('await', body), ENV, f)).status).toBe(202);
    const [url, init] = f.mock.calls[2];
    expect(url).toBe('https://db.example.test/rest/v1/rpc/await_cams_statement');
    expect(JSON.parse(String(init?.body))).toEqual({
      p_investor: 'a2',
      p_runner: 'github',
      p_portfolio: PORTFOLIO,
      p_from_date: '2025-01-01',
      p_to_date: '2025-06-30',
    });
    expect(urls(f)[3]).toContain('/workflows/cams.yml/dispatches');

    const server = stub();
    const resp = await handleCams(req('await', { ...body, runner: 'server' }), ENV, server);
    expect(resp.status).toBe(202);
    expect(server).toHaveBeenCalledTimes(3);

    const undated = stub();
    const refused = await handleCams(req('await', SYNC), ENV, undated);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      message: 'Choose an end date between the start date and today',
    });
    expect(undated).toHaveBeenCalledTimes(2);
  });

  it('checks for an awaited email without a portfolio or date', async () => {
    const f = stub();
    expect((await handleCams(req('check', { investor: 'a1' }), ENV, f)).status).toBe(202);
    const [url, init] = f.mock.calls[2];
    expect(url).toBe('https://db.example.test/rest/v1/rpc/check_cams_sync');
    expect(JSON.parse(String(init?.body))).toEqual({ p_investor: 'a1' });
  });

  it('only queues a sync for the server, and needs no GitHub settings for it', async () => {
    const f = stub();
    const env = { ...ENV, GITHUB_REPO: undefined, GITHUB_TOKEN: undefined };
    const resp = await handleCams(req('sync', { ...SYNC, runner: 'server' }), env, f);
    expect(resp.status).toBe(202);
    expect(JSON.parse(String(f.mock.calls[2][1]?.body))).toMatchObject({ p_runner: 'server' });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('uses GitHub for a page that does not send a runner', async () => {
    const f = stub();
    const resp = await handleCams(req('sync', { ...SYNC, runner: undefined }), ENV, f);
    expect(resp.status).toBe(202);
    expect(JSON.parse(String(f.mock.calls[2][1]?.body))).toMatchObject({ p_runner: 'github' });
    expect(urls(f)[3]).toContain('/workflows/cams.yml/dispatches');
  });

  it('looks for an awaited email where its statement was requested', async () => {
    const claimed = (runner: string) =>
      stub({ claim: respond(200, [{ claimed: true, next_allowed_at: NEXT, runner }]) });
    const server = claimed('server');
    expect((await handleCams(req('check', { investor: 'a1' }), ENV, server)).status).toBe(202);
    expect(server).toHaveBeenCalledTimes(3);
    const github = claimed('github');
    expect((await handleCams(req('check', { investor: 'a1' }), ENV, github)).status).toBe(202);
    expect(urls(github)[3]).toContain('/workflows/cams.yml/dispatches');
    const unset = { ...ENV, GITHUB_TOKEN: undefined };
    const check = await handleCams(req('check', { investor: 'a1' }), unset, claimed('github'));
    expect(check.status).toBe(503);
  });

  it.each([
    [{ ...SYNC, investor: 'nobody' }, 'Unknown investor'],
    [{ ...SYNC, portfolio: 'mine' }, 'Choose an active portfolio'],
    [{ ...SYNC, from_date: 'last year' }, 'Choose a start date up to today'],
    [{ ...SYNC, runner: 'laptop' }, 'Choose where to run the sync'],
    ['not an object', 'Unknown investor'],
  ])('refuses bad input before queuing (%#)', async (body, message) => {
    const f = stub();
    const resp = await handleCams(req('sync', body), ENV, f);
    expect(resp.status).toBe(400);
    expect(await resp.json()).toEqual({ status: 'error', message });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('does not claim a slot when the workflow could not be started anyway', async () => {
    const f = stub();
    const resp = await handleCams(req('sync', SYNC), { ...ENV, GITHUB_TOKEN: '' }, f);
    expect(resp.status).toBe(503);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('reports the cooldown without starting the workflow', async () => {
    const f = stub({ claim: respond(200, [{ claimed: false, next_allowed_at: NEXT }]) });
    const resp = await handleCams(req('sync', SYNC), ENV, f);
    expect(resp.status).toBe(429);
    expect(Number(resp.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await resp.json()).toEqual({ status: 'cooldown', nextAllowedAt: NEXT });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('passes on only the queue messages the owner can act on', async () => {
    const known = stub({ claim: respond(403, { message: 'Choose an active portfolio' }) });
    const refused = await handleCams(req('sync', SYNC), ENV, known);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ message: 'Choose an active portfolio' });

    const denied = stub({ claim: respond(403, { message: 'permission denied for x' }) });
    expect((await handleCams(req('sync', SYNC), ENV, denied)).status).toBe(401);

    const broken = stub({ claim: respond(500, { message: 'internal detail' }) });
    const failed = await handleCams(req('sync', SYNC), ENV, broken);
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain('internal detail');
  });

  it('answers 502 for an empty claim or an unreachable database', async () => {
    const empty = stub({ claim: respond(200, []) });
    expect((await handleCams(req('sync', SYNC), ENV, empty)).status).toBe(502);
    const down = stub({
      claim: () => {
        throw new Error('offline');
      },
    });
    expect((await handleCams(req('sync', SYNC), ENV, down)).status).toBe(502);
  });

  it('says so when GitHub does not start the workflow, and never logs a token', async () => {
    const resp = await handleCams(
      req('sync', SYNC),
      ENV,
      stub({ dispatch: respond(403, { message: 'gh-token' }) }),
    );
    expect(resp.status).toBe(502);
    expect(await resp.json()).toMatchObject({ status: 'error', nextAllowedAt: NEXT });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/gh-token|user-token/);
  });
});

describe('parseInvestors', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('drops malformed entries and values', () => {
    expect(parseInvestors('nonsense')).toEqual([]);
    expect(parseInvestors('{}')).toEqual([]);
    expect(
      parseInvestors(
        '[null, {"id":"a 1","label":"x"}, {"id":"a1","label":""}, {"id":"b","label":"B"}]',
      ),
    ).toEqual([{ id: 'b', label: 'B' }]);
  });
});
