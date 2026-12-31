import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { LastSync, LastSyncs, STOCK_SYNC_KEY, readLastSyncs } from './last-sync';
import { SUPABASE } from './supabase.client';

/** A holding as the Worker returns it (worker/kite.ts). */
export interface KiteHolding {
  tradingsymbol: string;
  exchange: string;
  isin: string;
  quantity: number;
  t1_quantity: number;
  average_price: number;
}

/** What survives the trip to Zerodha's login page, in this browser's localStorage. */
export interface KitePending {
  state: string;
  portfolioId: string;
}

/** Holdings handed from the callback page to the Stocks import preview. */
export interface KiteHandoff {
  portfolioId: string;
  holdings: KiteHolding[];
}

export const KITE_LOGIN_ORIGIN = 'https://kite.zerodha.com';
const CALLBACK_PATH = '/stocks/kite-callback';
const PENDING_KEY = 'kite-sync-pending';
const PENDING_MS = 15 * 60_000;

/**
 * Stocks › Sync from Kite, for a portfolio with a Zerodha account in Settings › Connections. The
 * Cloudflare Worker at /api/kite/* talks to Kite: it
 * returns the Zerodha login URL, then exchanges the one-time request token for the holdings
 * (docs/ARCHITECTURE.md, "Kite"). Holdings are written by the existing import, under RLS.
 */
@Injectable({ providedIn: 'root' })
export class KiteService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);

  /** Last imports, shared across devices through `settings`. */
  readonly lastSyncs = signal<LastSyncs>({});
  private handoff: KiteHandoff | null = null;

  constructor() {
    effect(() => {
      if (this.auth.isSignedIn()) {
        void this.loadLastSyncs();
      } else {
        this.lastSyncs.set({});
        this.handoff = null;
      }
    });
  }

  async loadLastSyncs(): Promise<void> {
    this.lastSyncs.set(await readLastSyncs(this.supabase, STOCK_SYNC_KEY));
  }

  /**
   * Records a completed import into `sync.portfolioId`. Best effort: the holdings are already saved, so
   * a failure here only means the time is not shown.
   */
  async recordSync(sync: LastSync): Promise<void> {
    const all = { ...this.lastSyncs(), [sync.portfolioId]: sync };
    this.lastSyncs.set(all);
    try {
      await this.supabase
        .from('settings')
        .upsert({ key: STOCK_SYNC_KEY, value: toJson(all) }, { onConflict: 'owner_id,key' });
    } catch {
      // Shown from memory for this session; the next sync stores it again.
    }
  }

  /** Asks the Worker for the login URL and goes there; returns a message if it cannot. */
  async startLogin(portfolioId: string): Promise<string | null> {
    const result = await this.call('/api/kite/login', { portfolio: portfolioId });
    if (!result.ok) return result.message;
    const { url, state } = result.body as { url?: unknown; state?: unknown };
    if (typeof url !== 'string' || typeof state !== 'string' || !this.isLoginUrl(url)) {
      return 'The server returned an unexpected Zerodha login address.';
    }
    const pending: KitePending = { state, portfolioId };
    // Not sessionStorage: from the installed app, Zerodha can return in another browser window.
    localStore()?.setItem(PENDING_KEY, JSON.stringify({ ...pending, startedAt: Date.now() }));
    this.document.location.assign(url);
    return null;
  }

  /** The login this browser started, read once: a reload of the callback cannot reuse it. */
  takePending(): KitePending | null {
    const storage = localStore();
    const raw = storage?.getItem(PENDING_KEY);
    storage?.removeItem(PENDING_KEY);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as Partial<KitePending & { startedAt: number }>;
      const age = Date.now() - (value.startedAt ?? Number.NaN);
      if (!(age >= 0 && age <= PENDING_MS)) return null;
      return typeof value.state === 'string' && typeof value.portfolioId === 'string'
        ? { state: value.state, portfolioId: value.portfolioId }
        : null;
    } catch {
      return null;
    }
  }

  async fetchHoldings(
    portfolioId: string,
    requestToken: string,
  ): Promise<{ holdings: KiteHolding[] } | { error: string }> {
    const result = await this.call('/api/kite/holdings', {
      portfolio: portfolioId,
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

  /** Zerodha's login page, or this site's callback page (where E2E's stubbed Worker points). */
  private isLoginUrl(url: string): boolean {
    try {
      const parsed = new URL(url, this.document.location.href);
      return (
        (parsed.origin === KITE_LOGIN_ORIGIN && parsed.pathname === '/connect/login') ||
        (parsed.origin === this.document.location.origin && parsed.pathname === CALLBACK_PATH)
      );
    } catch {
      return false;
    }
  }

  private async call(
    path: string,
    body: object,
  ): Promise<{ ok: boolean; body: object; message: string }> {
    try {
      const { data } = await this.supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { ok: false, body: {}, message: 'Sign in again to sync from Zerodha.' };
      const resp = await fetch(path, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const parsed = await readBody(resp);
      return { ok: resp.ok, body: parsed, message: messageFor(resp.status, parsed) };
    } catch {
      return { ok: false, body: {}, message: 'Could not reach the server. Try again.' };
    }
  }
}

/** Null where the browser refuses storage; the callback then asks to start again. */
function localStore(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** Plain object literals, which the generated `Json` type accepts (interfaces are not). */
function toJson(syncs: LastSyncs) {
  return Object.fromEntries(Object.entries(syncs).map(([id, sync]) => [id, { ...sync }]));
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
