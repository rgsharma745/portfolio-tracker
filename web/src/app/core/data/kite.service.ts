import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SUPABASE } from './supabase.client';

/** A Zerodha account configured in the Worker (KITE_ACCOUNTS); never its keys. */
export interface KiteAccountOption {
  id: string;
  label: string;
}

/** A holding as the Worker returns it (worker/kite.ts). */
export interface KiteHolding {
  tradingsymbol: string;
  exchange: string;
  isin: string;
  quantity: number;
  t1_quantity: number;
  average_price: number;
}

/** What survives the trip to Zerodha's login page, in this tab's sessionStorage. */
export interface KitePending {
  state: string;
  account: string;
  portfolioId: string;
}

/** Holdings handed from the callback page to the Stocks import preview. */
export interface KiteHandoff {
  account: KiteAccountOption;
  portfolioId: string;
  holdings: KiteHolding[];
}

/** The last import from one Zerodha account (settings key `kite_last_sync`). */
export interface KiteLastSync {
  /** ISO timestamp of the import. */
  at: string;
  portfolioId: string;
  holdings: number;
  deleted: number;
}

export const KITE_LAST_SYNC_KEY = 'kite_last_sync';
export const KITE_LOGIN_ORIGIN = 'https://kite.zerodha.com';
const PENDING_KEY = 'kite-sync-pending';
const PORTFOLIO_KEY = 'kite-sync-portfolio:';

/**
 * Stocks › Sync from Kite. The Cloudflare Worker at /api/kite/* holds the Kite API secrets: it
 * returns the Zerodha login URL, then exchanges the one-time request token for the holdings
 * (docs/ARCHITECTURE.md, "Kite"). Holdings are written by the existing import, under RLS.
 */
@Injectable({ providedIn: 'root' })
export class KiteService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);

  readonly accounts = signal<KiteAccountOption[]>([]);
  /** Last import per account id, shared across devices through `settings`. */
  readonly lastSyncs = signal<Readonly<Record<string, KiteLastSync>>>({});
  private handoff: KiteHandoff | null = null;
  private loadingAccounts: Promise<void> | null = null;

  constructor() {
    effect(() => {
      if (this.auth.isSignedIn()) {
        void this.loadAccounts();
        void this.loadLastSyncs();
      } else {
        this.accounts.set([]);
        this.lastSyncs.set({});
      }
    });
  }

  /** Lists the accounts; a call while a load is in flight shares it. */
  loadAccounts(): Promise<void> {
    this.loadingAccounts ??= this.fetchAccounts().finally(() => (this.loadingAccounts = null));
    return this.loadingAccounts;
  }

  private async fetchAccounts(): Promise<void> {
    const result = await this.call('GET', '/api/kite/accounts');
    const list = (result.body as { accounts?: unknown }).accounts;
    this.accounts.set(result.ok && Array.isArray(list) ? list.filter(isAccountOption) : []);
  }

  async loadLastSyncs(): Promise<void> {
    const { data } = await this.supabase
      .from('settings')
      .select('value')
      .eq('key', KITE_LAST_SYNC_KEY)
      .maybeSingle();
    this.lastSyncs.set(parseLastSyncs(data?.value));
  }

  /**
   * Records a completed import from `account`. Best effort: the holdings are already saved, so
   * a failure here only means the time is not shown.
   */
  async recordSync(account: string, sync: KiteLastSync): Promise<void> {
    const all = { ...this.lastSyncs(), [account]: sync };
    this.lastSyncs.set(all);
    try {
      await this.supabase
        .from('settings')
        .upsert({ key: KITE_LAST_SYNC_KEY, value: toJson(all) }, { onConflict: 'owner_id,key' });
    } catch {
      // Shown from memory for this session; the next sync stores it again.
    }
  }

  /** The portfolio last synced from this account, if remembered in this browser. */
  rememberedPortfolio(account: string): string | null {
    return this.storage('local')?.getItem(PORTFOLIO_KEY + account) ?? null;
  }

  /** Asks the Worker for the login URL and goes there; returns a message if it cannot. */
  async startLogin(account: string, portfolioId: string): Promise<string | null> {
    const result = await this.call('POST', '/api/kite/login', { account });
    if (!result.ok) return result.message;
    const { url, state } = result.body as { url?: unknown; state?: unknown };
    if (typeof url !== 'string' || typeof state !== 'string' || !this.isLoginUrl(url)) {
      return 'The server returned an unexpected Zerodha login address.';
    }
    const pending: KitePending = { state, account, portfolioId };
    this.storage('session')?.setItem(PENDING_KEY, JSON.stringify(pending));
    this.storage('local')?.setItem(PORTFOLIO_KEY + account, portfolioId);
    this.document.location.assign(url);
    return null;
  }

  /** The login this tab started, read once: a reload of the callback cannot reuse it. */
  takePending(): KitePending | null {
    const storage = this.storage('session');
    const raw = storage?.getItem(PENDING_KEY);
    storage?.removeItem(PENDING_KEY);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as Partial<KitePending>;
      return typeof value.state === 'string' &&
        typeof value.account === 'string' &&
        typeof value.portfolioId === 'string'
        ? { state: value.state, account: value.account, portfolioId: value.portfolioId }
        : null;
    } catch {
      return null;
    }
  }

  async fetchHoldings(
    account: string,
    requestToken: string,
  ): Promise<{ holdings: KiteHolding[] } | { error: string }> {
    const result = await this.call('POST', '/api/kite/holdings', {
      account,
      request_token: requestToken,
    });
    if (!result.ok) return { error: result.message };
    const holdings = (result.body as { holdings?: unknown }).holdings;
    return Array.isArray(holdings)
      ? { holdings: holdings as KiteHolding[] }
      : { error: 'The server returned holdings in an unexpected format.' };
  }

  setHandoff(handoff: KiteHandoff): void {
    this.handoff = handoff;
  }

  /** The holdings waiting for the Stocks preview, handed over once. */
  takeHandoff(): KiteHandoff | null {
    const handoff = this.handoff;
    this.handoff = null;
    return handoff;
  }

  /** Zerodha's login page, or this site (E2E stubs the Worker with a same-origin URL). */
  private isLoginUrl(url: string): boolean {
    try {
      const parsed = new URL(url, this.document.location.href);
      return (
        (parsed.origin === KITE_LOGIN_ORIGIN && parsed.pathname === '/connect/login') ||
        parsed.origin === this.document.location.origin
      );
    } catch {
      return false;
    }
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    body?: object,
  ): Promise<{ ok: boolean; body: object; message: string }> {
    try {
      const { data } = await this.supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false, body: {}, message: 'Sign in again to sync from Zerodha.' };
      const resp = await fetch(path, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const parsed = await readBody(resp);
      return { ok: resp.ok, body: parsed, message: messageFor(resp.status, parsed) };
    } catch {
      return { ok: false, body: {}, message: 'Could not reach the server. Try again.' };
    }
  }

  private storage(kind: 'local' | 'session'): Storage | null {
    try {
      return kind === 'local' ? localStorage : sessionStorage;
    } catch {
      return null;
    }
  }
}

/** Plain object literals, which the generated `Json` type accepts (interfaces are not). */
function toJson(syncs: Readonly<Record<string, KiteLastSync>>) {
  return Object.fromEntries(
    Object.entries(syncs).map(([id, s]) => [
      id,
      { at: s.at, portfolioId: s.portfolioId, holdings: s.holdings, deleted: s.deleted },
    ]),
  );
}

/** Valid entries of the stored value; anything malformed is dropped. */
export function parseLastSyncs(value: unknown): Record<string, KiteLastSync> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const result: Record<string, KiteLastSync> = {};
  for (const [account, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (
      typeof e['at'] === 'string' &&
      !Number.isNaN(Date.parse(e['at'])) &&
      typeof e['portfolioId'] === 'string' &&
      typeof e['holdings'] === 'number' &&
      typeof e['deleted'] === 'number'
    ) {
      result[account] = {
        at: e['at'],
        portfolioId: e['portfolioId'],
        holdings: e['holdings'],
        deleted: e['deleted'],
      };
    }
  }
  return result;
}

function isAccountOption(value: unknown): value is KiteAccountOption {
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
  if (status === 401) return 'Sign in again to sync from Zerodha.';
  const message = (body as { message?: unknown }).message;
  return typeof message === 'string' && message ? message : 'Could not sync from Zerodha.';
}
