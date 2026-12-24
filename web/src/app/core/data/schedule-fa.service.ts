import { Injectable, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import type {
  FaAdjustment,
  FaCompanyRef,
  FaDetails,
  FaDividend,
  FaPriceYear,
  FaRateYear,
  FaTrade,
} from '../calc/schedule-fa';
import { SUPABASE } from './supabase.client';
import { WriteError, writeErrorMessage } from './write-error';

type Owned<T> = T & { portfolio_id: string };

/** What Schedule FA needs beyond the ledgers other services already load. */
export interface FaLedger {
  trades: Owned<FaTrade>[];
  adjustments: Owned<FaAdjustment>[];
  walletDividends: Owned<FaDividend>[];
  /** Entity details entered for US broker holdings, by ticker. */
  companies: ReadonlyMap<string, FaDetails>;
  rates: FaRateYear[];
}

interface Result<T> {
  data: T[] | null;
  error: unknown;
}

const PAGE_SIZE = 500;
const EMPTY: FaLedger = {
  trades: [],
  adjustments: [],
  walletDividends: [],
  companies: new Map(),
  rates: [],
};

/** Data for the Schedule FA page (docs/DATA_MODEL.md, "Schedule FA"). The page starts loading. */
@Injectable({ providedIn: 'root' })
export class ScheduleFaService {
  private readonly db = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  /** Bumped by each load and on sign-out, so a slower earlier answer is dropped. */
  private request = 0;
  private priceRequest = 0;

  readonly ledger = signal<FaLedger>(EMPTY);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  /** Closes for one year and the year before it, or null until they have loaded. */
  readonly prices = signal<{ year: number; rows: FaPriceYear[] } | null>(null);

  constructor() {
    effect(() => {
      if (this.auth.isSignedIn()) return;
      this.request++;
      this.priceRequest++;
      this.ledger.set(EMPTY);
      this.prices.set(null);
      this.loaded.set(false);
      this.error.set(null);
    });
  }

  async load(): Promise<void> {
    const request = ++this.request;
    this.error.set(null);
    const [trades, adjustments, dividends, companies, rates] = await Promise.all([
      readAll((from, to) =>
        this.db
          .from('foreign_trades')
          .select('portfolio_id, symbol, entry_date, sequence_no, side, quantity, amount')
          .order('id')
          .range(from, to),
      ),
      readAll((from, to) =>
        this.db
          .from('foreign_holding_adjustments')
          .select('portfolio_id, symbol, effective_on, kind, quantity')
          .order('id')
          .range(from, to),
      ),
      readAll((from, to) =>
        this.db
          .from('foreign_wallet_movements')
          .select('portfolio_id, symbol, entry_date, gross_amount')
          .eq('side', 'dividend')
          .order('id')
          .range(from, to),
      ),
      readAll((from, to) =>
        this.db.from('foreign_companies').select('*').order('id').range(from, to),
      ),
      readAll((from, to) =>
        this.db.from('fa_rates').select('year, rates, source').order('year').range(from, to),
      ),
    ]);
    if (request !== this.request) return;
    if (!trades || !adjustments || !dividends || !companies || !rates) {
      this.error.set('Could not load the data for Schedule FA.');
      return;
    }
    this.ledger.set({
      trades: trades.map((row) => ({ ...row, side: row.side === 'sell' ? 'sell' : 'buy' })),
      adjustments,
      walletDividends: dividends.flatMap((row) =>
        row.symbol && row.gross_amount !== null
          ? [
              {
                portfolio_id: row.portfolio_id,
                symbol: row.symbol,
                paidOn: row.entry_date,
                gross: row.gross_amount,
              },
            ]
          : [],
      ),
      companies: new Map(companies.map((row) => [row.symbol, row])),
      // The migration checks that these JSON columns hold the shape the job writes.
      rates: rates as unknown as FaRateYear[],
    });
    this.loaded.set(true);
  }

  async loadPrices(year: number): Promise<void> {
    const request = ++this.priceRequest;
    const rows = await readAll((from, to) =>
      this.db
        .from('fa_prices')
        .select('symbol, year, closes, splits, name, instrument_type, updated_at')
        .in('year', [year - 1, year])
        .order('symbol')
        .order('year')
        .range(from, to),
    );
    if (request !== this.priceRequest) return;
    if (!rows) {
      this.error.set('Could not load the prices for Schedule FA.');
      return;
    }
    this.prices.set({ year, rows: rows as unknown as FaPriceYear[] });
  }

  /** An employer's name belongs to its RSU, ESOP or ESPP company and is not changed here. */
  async saveDetails(ref: FaCompanyRef, details: FaDetails): Promise<WriteError> {
    const { name, ...entity } = details;
    const { error } =
      ref.kind === 'ticker'
        ? await this.db
            .from('foreign_companies')
            .upsert({ symbol: ref.symbol, name, ...entity }, { onConflict: 'owner_id,symbol' })
        : await this.db.from('equity_securities').update(entity).eq('id', ref.id);
    return error ? writeErrorMessage(error) : null;
  }
}

/** The API returns at most 1,000 rows, so read in pages; null when a page fails. */
async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<Result<T>>,
): Promise<T[] | null> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error || !data) return null;
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}
