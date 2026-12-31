import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Tables } from '../db.types';
import { CamsPreview, parseCamsPreview } from './cams-preview';
import { HoldingsService } from './holdings.service';
import { LastSyncs, MF_SYNC_KEY, readLastSyncs } from './last-sync';
import { MfTransactionsService } from './mf-transactions.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

/** An investor from Settings › Connections, as the Worker lists it; never their email or passwords. */
export interface CamsInvestorOption {
  id: string;
  label: string;
}

/** A sync without its preview, which is large and loaded only for the review. */
export type CamsSync = Pick<
  Tables<'cams_syncs'>,
  | 'id'
  | 'investor'
  | 'portfolio_id'
  | 'request_id'
  | 'runner'
  | 'from_date'
  | 'to_date'
  | 'status'
  | 'message'
  | 'started_at'
>;

/** Which job works on a sync: the GitHub workflow, or the owner's server on its own schedule. */
export type CamsRunner = 'github' | 'server';

/** Who fills in the CAMS form: the owner, or the job. */
export type CamsMethod = 'manual' | 'automatic';

/** Between statement requests; matches request_cams_sync (migration 0045). */
export const CAMS_COOLDOWN_MS = 30 * 60_000;
/**
 * Before looking for an awaited email again; matches check_cams_sync (migration 0045) and, while a
 * sync is in progress, await_cams_statement (migration 0054).
 */
export const CAMS_CHECK_COOLDOWN_MS = 15 * 60_000;
/** The workflow's time limit (cams.yml): a sync that started earlier is no longer running. */
export const CAMS_RUN_LIMIT_MS = 20 * 60_000;
/** A server that has not picked up a sync by now is probably not running its schedule. */
export const CAMS_SERVER_LATE_MS = 15 * 60_000;
export const CAMS_POLL_MS = 20_000;

const COLUMNS =
  'id, investor, portfolio_id, request_id, runner, from_date, to_date, status, message, started_at';
const IN_PROGRESS = new Set(['queued', 'requesting', 'waiting']);

/** When this sync may run (or, with the check cooldown, look for its email) again; null if now. */
export function camsNextAllowed(
  sync: CamsSync,
  now: number,
  cooldown = CAMS_COOLDOWN_MS,
): string | null {
  const next = Date.parse(sync.started_at) + cooldown;
  return next > now ? new Date(next).toISOString() : null;
}

/** When this investor's next sync may start: only CAMS itself needs the long pause. */
export function camsNextSync(sync: CamsSync, now: number, method: CamsMethod): string | null {
  if (method === 'automatic') return camsNextAllowed(sync, now);
  return IN_PROGRESS.has(sync.status) ? camsNextAllowed(sync, now, CAMS_CHECK_COOLDOWN_MS) : null;
}

export function camsInProgress(sync: CamsSync, now: number): boolean {
  return IN_PROGRESS.has(sync.status) && Date.parse(sync.started_at) + CAMS_RUN_LIMIT_MS > now;
}

/**
 * Mutual Funds › Sync from CAMS. The Worker at /api/cams/* queues a statement request, or the wait
 * for one the owner makes by hand, for the job on GitHub (which it starts) or on the owner's
 * server. The job leaves a preview in `cams_syncs` (docs/ARCHITECTURE.md, "CAMS"). The import runs
 * in the database from that stored preview; no rows are sent from here.
 */
@Injectable({ providedIn: 'root' })
export class CamsService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);
  private readonly holdings = inject(HoldingsService);
  private readonly transactions = inject(MfTransactionsService);
  private readonly document = inject(DOCUMENT);

  readonly investors = signal<CamsInvestorOption[]>([]);
  readonly syncs = signal<CamsSync[]>([]);
  /** Last import per investor id, shared across devices through `settings`. */
  readonly lastSyncs = signal<LastSyncs>({});
  /** Moves with every read, so time limits in the UI pass without a reload. */
  readonly now = signal(Date.now());
  private readonly polling = computed(() =>
    this.syncs().some((s) => camsInProgress(s, this.now())),
  );
  /** Bumped on sign-out so a load still in flight does not bring the data back. */
  private session = 0;

  constructor() {
    effect(() => {
      if (this.auth.isSignedIn()) {
        void this.loadInvestors();
      } else {
        this.session++;
        this.investors.set([]);
        this.syncs.set([]);
        this.lastSyncs.set({});
      }
    });
    effect(() => {
      this.refresher.tick();
      if (this.auth.isSignedIn()) void this.refresher.track(untracked(() => this.loadAll()));
    });
    effect((onCleanup) => {
      if (!this.polling()) return;
      const timer = setInterval(() => {
        if (this.document.visibilityState === 'visible') void this.loadSyncs();
      }, CAMS_POLL_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  async loadInvestors(): Promise<void> {
    const session = this.session;
    const result = await this.call('GET', '/api/cams/investors');
    if (session !== this.session) return;
    const list = (result.body as { investors?: unknown }).investors;
    this.investors.set(result.ok && Array.isArray(list) ? list.filter(isInvestorOption) : []);
  }

  private async loadAll(): Promise<void> {
    await Promise.all([this.loadSyncs(), this.loadLastSyncs()]);
  }

  async loadLastSyncs(): Promise<void> {
    const session = this.session;
    const syncs = await readLastSyncs(this.supabase, MF_SYNC_KEY);
    if (session === this.session) this.lastSyncs.set(syncs);
  }

  /** Reads the syncs. A failed read keeps what is shown; the next poll or refresh tries again. */
  async loadSyncs(): Promise<void> {
    const session = this.session;
    const { data } = await this.supabase.from('cams_syncs').select(COLUMNS).order('investor');
    if (session !== this.session) return;
    this.now.set(Date.now());
    if (data) this.syncs.set(data);
  }

  /** Asks for a statement; returns a message if it could not be started. */
  start(
    investor: string,
    portfolio: string,
    fromDate: string,
    runner: CamsRunner,
  ): Promise<string | null> {
    return this.trigger('/api/cams/sync', { investor, portfolio, from_date: fromDate, runner });
  }

  /** Waits for the email of a statement the owner requests on the CAMS site. */
  awaitStatement(
    investor: string,
    portfolio: string,
    fromDate: string,
    toDate: string,
    runner: CamsRunner,
  ): Promise<string | null> {
    return this.trigger('/api/cams/await', {
      investor,
      portfolio,
      from_date: fromDate,
      to_date: toDate,
      runner,
    });
  }

  /** Looks for an awaited email again, without asking CAMS for another statement. */
  check(investor: string): Promise<string | null> {
    return this.trigger('/api/cams/check', { investor });
  }

  async loadPreview(sync: CamsSync): Promise<{ preview: CamsPreview } | { error: string }> {
    const { data, error } = await this.supabase
      .from('cams_syncs')
      .select('preview')
      .eq('id', sync.id)
      .eq('request_id', sync.request_id)
      .maybeSingle();
    if (error) return { error: 'Could not load the statement. Try again.' };
    const preview = parseCamsPreview(data?.preview);
    if (preview) return { preview };
    await this.loadSyncs();
    return {
      error: data?.preview
        ? 'The statement could not be read. Sync again.'
        : 'This statement is no longer waiting for review.',
    };
  }

  /** Imports the reviewed statement, then reloads the holdings and transactions. */
  async importSync(sync: CamsSync): Promise<{ error: string | null; imported: number }> {
    const { data, error } = await this.supabase.rpc('import_cams_sync', {
      p_sync: sync.id,
      p_request: sync.request_id,
    });
    if (error) {
      void this.loadSyncs();
      return { error: importMessage(error), imported: 0 };
    }
    await Promise.all([this.loadAll(), this.holdings.load(), this.transactions.load()]);
    return { error: null, imported: data ?? 0 };
  }

  private async trigger(path: string, body: object): Promise<string | null> {
    const result = await this.call('POST', path, body);
    // Also after an error: the request may be queued although the job did not start.
    await this.loadSyncs();
    if (result.ok) return null;
    const next = (result.body as { nextAllowedAt?: unknown }).nextAllowedAt;
    if (result.status === 429 && typeof next === 'string' && !Number.isNaN(Date.parse(next))) {
      return `This investor was synced recently. Try again after ${timeOf(next)}.`;
    }
    return result.message;
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    body?: object,
  ): Promise<{ ok: boolean; status: number; body: object; message: string }> {
    try {
      const { data } = await this.supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false, status: 401, body: {}, message: SIGN_IN };
      const resp = await fetch(path, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const parsed = await readBody(resp);
      return {
        ok: resp.ok,
        status: resp.status,
        body: parsed,
        message: messageFor(resp.status, parsed),
      };
    } catch {
      return {
        ok: false,
        status: 0,
        body: {},
        message: 'Could not reach the server. Try again.',
      };
    }
  }
}

const SIGN_IN = 'Sign in again to sync from CAMS.';

function timeOf(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  );
}

/** import_cams_sync raises 22023 with a message written for the owner. */
function importMessage(error: { code?: string; message?: string }): string {
  if (error.code === '22023' && error.message) return `${error.message}.`;
  if (error.code === '23505') {
    return 'Some of these transactions already belong to another portfolio. Sync again into that portfolio.';
  }
  return 'Could not import the statement. Nothing was changed. Try again.';
}

function isInvestorOption(value: unknown): value is CamsInvestorOption {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v['id'] === 'string' && typeof v['label'] === 'string';
}

async function readBody(resp: Response): Promise<object> {
  try {
    const body: unknown = await resp.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

function messageFor(status: number, body: object): string {
  if (status === 401) return SIGN_IN;
  const message = (body as { message?: unknown }).message;
  return typeof message === 'string' && message ? message : 'Could not sync from CAMS.';
}
