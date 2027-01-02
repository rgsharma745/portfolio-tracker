import { Injectable, inject } from '@angular/core';
import type { IndmoneyHolding, TrackerPosition } from '../calc/indmoney';
import { SUPABASE } from './supabase.client';

/** The INDmoney account a token belongs to (worker/indmoney.ts). */
export interface IndmoneyProfile {
  userId: string;
  accounts: { status: string; ending: string | null }[];
}

/** USD balances of one INDmoney wallet. They can overlap, so they are never added up. */
export interface IndmoneyWallet {
  name: string;
  trading: number;
  withdrawable: number;
  pendingWithdrawal: number;
  blocked: number;
  rewards: number;
}

/** What the tracker has for one portfolio, read fresh for the comparison. */
export interface TrackerUsAccount {
  positions: TrackerPosition[];
  /** Null when the portfolio has no wallet, trade or dividend entries. */
  cash: number | null;
  /** Holdings come from saved trades, so INDmoney's cannot be imported beside them. */
  hasTrades: boolean;
  /** A sync is already saved beside the trades. */
  hasSync: boolean;
  /** Last trade date per symbol. */
  latestTrades: ReadonlyMap<string, string>;
}

export type Answer<T> = { value: T; error?: undefined } | { value?: undefined; error: string };

/** INDmoney allows 10 requests a minute, so a long list may need to wait for the next minute. */
const MAX_WAITS = 3;
const MAX_PAGES = 1001;
const INCOMPLETE =
  'INDmoney’s holdings changed or came back incomplete, so nothing was compared. Refresh to try again.';

/**
 * US stocks › Sync from INDmoney: reads an account through the Worker at /api/indmoney/* and the
 * tracker's own figures. Nothing is written here. The MPIN, code and token are arguments of each call and are never
 * kept here.
 */
@Injectable({ providedIn: 'root' })
export class IndmoneyService {
  private readonly supabase = inject(SUPABASE);

  /**
   * Exchanges the typed MPIN and authenticator code for an access token. Sent once: a rate limit is
   * not waited out, because the code would have expired and wrong tries lock the account.
   */
  async signIn(
    login: { portfolio: string; mpin: string; totp: string },
    signal: AbortSignal,
  ): Promise<Answer<string>> {
    const { value, error } = await this.call<{ token: string }>('sign-in', login, signal, 0);
    return error === undefined ? { value: value.token } : { error };
  }

  async profile(token: string, signal: AbortSignal): Promise<Answer<IndmoneyProfile>> {
    const { value, error } = await this.call<IndmoneyProfile>('profile', { token }, signal);
    if (error !== undefined) return { error };
    return value.accounts.length
      ? { value }
      : { error: 'INDmoney found no US stocks account for this token.' };
  }

  async wallets(token: string, signal: AbortSignal): Promise<Answer<IndmoneyWallet[]>> {
    const { value, error } = await this.call<{ wallets: IndmoneyWallet[] }>(
      'wallet',
      { token },
      signal,
    );
    return error === undefined ? { value: value.wallets } : { error };
  }

  /** Every page of holdings, or an error: never a part of them. */
  async holdings(token: string, signal: AbortSignal): Promise<Answer<IndmoneyHolding[]>> {
    const holdings: IndmoneyHolding[] = [];
    const seen = new Set<string>();
    let offset = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { value, error } = await this.call<{
        holdings: IndmoneyHolding[];
        nextOffset: number | null;
      }>('holdings', { token, offset }, signal);
      if (error !== undefined) return { error };
      for (const holding of value.holdings) {
        // The list moved between pages, so another holding may have been skipped.
        if (seen.has(holding.securityId)) return { error: INCOMPLETE };
        seen.add(holding.securityId);
        holdings.push(holding);
      }
      if (value.nextOffset === null) return { value: holdings };
      if (value.nextOffset <= offset) return { error: INCOMPLETE };
      offset = value.nextOffset;
    }
    return { error: INCOMPLETE };
  }

  async tracker(portfolioId: string): Promise<Answer<TrackerUsAccount>> {
    const db = this.supabase;
    const [positions, wallet, trades, sync] = await Promise.all([
      db
        .from('v_stock_positions')
        .select('id, symbol, quantity::text, avg_price, invested, buy_commission')
        .eq('portfolio_id', portfolioId)
        .eq('market', 'US'),
      db
        .from('v_foreign_wallet_balances')
        .select('balance')
        .eq('portfolio_id', portfolioId)
        .eq('currency', 'USD')
        .maybeSingle(),
      // Only recent trades can be newer than INDmoney's figures, so the latest ones are enough.
      db
        .from('foreign_trades')
        .select('symbol, entry_date')
        .eq('portfolio_id', portfolioId)
        .order('entry_date', { ascending: false })
        .limit(500),
      db.from('us_syncs').select('id').eq('portfolio_id', portfolioId).maybeSingle(),
    ]);
    if (positions.error || wallet.error || trades.error || sync.error) {
      return { error: 'Could not load this portfolio’s US stocks. Refresh to try again.' };
    }
    const latestTrades = new Map<string, string>();
    for (const { symbol, entry_date } of trades.data) {
      if (!latestTrades.has(symbol)) latestTrades.set(symbol, entry_date);
    }
    return {
      value: {
        positions: positions.data.map((p) => ({
          id: p.id ?? '',
          symbol: p.symbol ?? '',
          quantity: p.quantity ?? '',
          avgPrice: p.avg_price,
          invested: p.invested ?? 0,
        })),
        cash: wallet.data?.balance ?? null,
        // Only holdings worked out from trades have a buy commission.
        hasTrades: trades.data.length > 0 || positions.data.some((p) => p.buy_commission !== null),
        hasSync: sync.data !== null,
        latestTrades,
      },
    };
  }

  /** Posts to the Worker, waiting as long as INDmoney asks when its rate limit is reached. */
  private async call<T>(
    path: string,
    body: object,
    signal: AbortSignal,
    maxWaits = MAX_WAITS,
  ): Promise<Answer<T>> {
    try {
      for (let waits = 0; ; waits++) {
        const { data } = await this.supabase.auth.getSession();
        const session = data.session?.access_token;
        if (!session) return { error: 'Sign in again to sync from INDmoney.' };
        const resp = await fetch(`/api/indmoney/${path}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          cache: 'no-store',
          signal,
        });
        if (resp.ok) return { value: (await resp.json()) as T };
        if (resp.status === 429 && waits < maxWaits) {
          await pause(Number(resp.headers.get('Retry-After')) || 60, signal);
          continue;
        }
        return { error: await messageFor(resp) };
      }
    } catch {
      return { error: 'Could not reach the server. Try again.' };
    }
  }
}

/** Resolves after `seconds`, or rejects as soon as the sync is closed. */
function pause(seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException('Stopped', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, seconds * 1000);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

async function messageFor(resp: Response): Promise<string> {
  if (resp.status === 401) return 'Sign in again to sync from INDmoney.';
  try {
    const { message } = (await resp.json()) as { message?: unknown };
    if (typeof message === 'string' && message) return message;
  } catch {
    // No JSON body: use the general message.
  }
  return 'Could not sync from INDmoney. Try again.';
}
