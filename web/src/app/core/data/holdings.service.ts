import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { navQuotes } from '../calc/mf';
import {
  foreignCash,
  foreignDeposited,
  priceQuotes,
  usdInrRate,
  walletFundingRates,
} from '../calc/stocks';
import { Tables, TablesInsert } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { withoutPortfolio } from './without-portfolio';
import { WriteError, writeErrorMessage } from './write-error';

export type MfHolding = Tables<'mf_holdings'>;
export type MfXirrRow = Tables<'mf_xirr'>;
export type StockHolding = Tables<'stock_holdings'> &
  Partial<Pick<Tables<'v_stock_positions'>, 'buy_commission'>>;
export type SavingsAccount = Tables<'savings_accounts'>;
export type NavLatest = Tables<'mf_nav_latest'>;
export type PriceLatest = Tables<'stock_price_latest'>;
export type FxLatest = Tables<'fx_latest'>;

export type MfHoldingInput = Omit<TablesInsert<'mf_holdings'>, 'owner_id'>;
export type StockHoldingInput = Omit<TablesInsert<'stock_holdings'>, 'owner_id'>;
export interface StockImportRow {
  symbol: string;
  quantity: number;
  avg_price: number;
  invested: number;
}
export type SavingsAccountInput = Omit<TablesInsert<'savings_accounts'>, 'owner_id'>;

type HoldingTable = 'mf_holdings' | 'stock_holdings' | 'savings_accounts';
type WalletCredit = Pick<
  Tables<'foreign_wallet_movements'>,
  'portfolio_id' | 'side' | 'amount' | 'exchange_rate' | 'inr_amount'
>;

/**
 * Holdings (funds, stocks and savings) and the latest market data that values them.
 * Everything is a few dozen rows, so it is loaded together once and shared by every page;
 * the calculations in core/calc turn it into values and totals.
 */
@Injectable({ providedIn: 'root' })
export class HoldingsService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly mf = signal<MfHolding[]>([]);
  readonly mfXirr = signal<MfXirrRow[]>([]);
  readonly stocks = signal<StockHolding[]>([]);
  readonly legacyUs = signal<StockHolding[]>([]);
  readonly foreignWallets = signal<Tables<'v_foreign_wallet_balances'>[]>([]);
  private readonly foreignCredits = signal<WalletCredit[]>([]);
  readonly foreignFundingRates = computed(() => walletFundingRates(this.foreignCredits()));
  readonly unratedDividendPortfolios = computed(
    () =>
      new Set(
        this.foreignCredits()
          .filter((row) => row.side === 'dividend' && row.amount > 0 && row.exchange_rate === null)
          .map((row) => row.portfolio_id),
      ),
  );

  foreignCash(ids: readonly string[]) {
    return foreignCash(this.foreignWallets(), ids, this.usdInr());
  }

  foreignDeposited(ids: readonly string[]) {
    return foreignDeposited(this.foreignCredits(), ids);
  }

  readonly savings = signal<SavingsAccount[]>([]);
  readonly navs = signal<NavLatest[]>([]);
  readonly prices = signal<PriceLatest[]>([]);
  readonly fx = signal<FxLatest[]>([]);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** True once data has loaded at least once, so a refresh does not flash skeletons. */
  readonly loaded = signal(false);
  /** Bumped on sign-out so a load still in flight does not bring the data back. */
  private session = 0;

  readonly navQuotes = computed(() => navQuotes(this.navs()));
  readonly priceQuotes = computed(() => priceQuotes(this.prices()));
  readonly usdInr = computed(() => usdInrRate(this.fx()));

  constructor() {
    effect(() => {
      this.refresher.tick();
      if (this.auth.isSignedIn()) {
        void this.refresher.track(this.load());
      } else {
        this.session++;
        this.mf.set([]);
        this.mfXirr.set([]);
        this.stocks.set([]);
        this.legacyUs.set([]);
        this.foreignWallets.set([]);
        this.foreignCredits.set([]);
        this.savings.set([]);
        this.navs.set([]);
        this.prices.set([]);
        this.fx.set([]);
        this.error.set(null);
        this.loaded.set(false);
      }
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const db = this.supabase;
    const results = await Promise.all([
      this.loadMf(),
      db.from('mf_xirr').select('*'),
      db.from('stock_holdings').select('*').order('symbol'),
      db.from('savings_accounts').select('*').order('bank'),
      db.from('mf_nav_latest').select('*'),
      db.from('stock_price_latest').select('*'),
      db.from('fx_latest').select('*'),
      db.from('v_stock_positions').select('*').eq('market', 'US').order('symbol'),
      db.from('v_foreign_wallet_balances').select('*'),
      this.loadWalletCredits(),
    ] as const);
    this.loading.set(false);
    if (session !== this.session) return;
    if (results.some((r) => r.error)) {
      this.error.set('Could not load your holdings.');
      return;
    }
    const [mf, mfXirr, stocks, savings, navs, prices, fx, us, wallets, credits] = results;
    this.mf.set(mf.data ?? []);
    this.mfXirr.set(mfXirr.data ?? []);
    this.legacyUs.set((stocks.data ?? []).filter((h) => h.market === 'US'));
    // Each view branch supplies the same required fields as stock_holdings.
    this.stocks.set([
      ...(stocks.data ?? []).filter((h) => h.market !== 'US'),
      ...((us.data ?? []) as StockHolding[]),
    ]);
    this.foreignWallets.set(wallets.data ?? []);
    this.foreignCredits.set(credits.data ?? []);
    this.savings.set(savings.data ?? []);
    this.navs.set(navs.data ?? []);
    this.prices.set(prices.data ?? []);
    this.fx.set(fx.data ?? []);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  private async loadWalletCredits() {
    const data: WalletCredit[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const result = await this.supabase
        .from('foreign_wallet_movements')
        .select('portfolio_id,side,amount,exchange_rate,inr_amount')
        .in('side', ['deposit', 'dividend'])
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (result.error) return result;
      data.push(...result.data);
      if (result.data.length < pageSize) return { data, error: null };
    }
  }

  private async loadMf() {
    const data: MfHolding[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const result = await this.supabase
        .from('mf_holdings')
        .select('*')
        .order('scheme_name')
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (result.error) return result;
      data.push(...result.data);
      if (result.data.length < pageSize) return { data, error: null };
    }
  }

  async saveMf(row: MfHoldingInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('mf_holdings');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error, 'This fund and folio are already in that portfolio.');
  }

  async saveStock(row: StockHoldingInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('stock_holdings');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error, 'This stock is already in that portfolio.');
  }

  async importIndianStocks(
    portfolioId: string,
    holdings: StockImportRow[],
    deleteIds: string[],
  ): Promise<{ error: WriteError; deleted: number }> {
    const { data, error } = await this.supabase.rpc('import_indian_stocks', {
      target_portfolio: portfolioId,
      holdings: holdings.map(({ symbol, quantity, avg_price, invested }) => ({
        symbol,
        quantity,
        avg_price,
        invested,
      })),
      delete_ids: deleteIds,
    });
    return { error: await this.afterWrite(error), deleted: data ?? 0 };
  }

  /**
   * Saves reviewed INDmoney holdings, and its cash as the wallet balance (null leaves the balance
   * as it is). Refused for a portfolio that has US trades.
   */
  async importUsHoldings(
    portfolioId: string,
    holdings: StockImportRow[],
    deleteIds: string[],
    cash: number | null,
  ): Promise<{ error: WriteError; deleted: number }> {
    const { data, error } = await this.supabase.rpc('import_us_holdings', {
      ...(cash === null ? {} : { cash }),
      target_portfolio: portfolioId,
      holdings: holdings.map(({ symbol, quantity, avg_price, invested }) => ({
        symbol,
        quantity,
        avg_price,
        invested,
      })),
      delete_ids: deleteIds,
    });
    if (error?.code === 'PT409') {
      return {
        error:
          'This portfolio now has US trades, so its holdings come from those. Refresh to compare.',
        deleted: 0,
      };
    }
    return { error: await this.afterWrite(error), deleted: data ?? 0 };
  }

  async saveSavings(row: SavingsAccountInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('savings_accounts');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error, 'This bank is already in that portfolio.');
  }

  async remove(table: HoldingTable, id: string): Promise<WriteError> {
    const { error } = await this.supabase.from(table).delete().eq('id', id);
    return this.afterWrite(error);
  }

  private async afterWrite(
    error: { code?: string } | null,
    duplicate?: string,
  ): Promise<WriteError> {
    if (error) return writeErrorMessage(error, duplicate);
    await this.load();
    return null;
  }
}
