import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { Tables, TablesInsert } from '../db.types';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';
import { withoutPortfolio } from './without-portfolio';
import { WriteError, writeErrorMessage } from './write-error';

export type StockTrade = Tables<'stock_trades'>;
export type StockSymbolMapping = Tables<'stock_symbol_map'>;
export type StockSymbolMappingInput = Pick<StockSymbolMapping, 'trade_symbol' | 'holding_symbol'>;
export type StockTradeInput = Omit<TablesInsert<'stock_trades'>, 'owner_id'>;

/**
 * Indian stock trades (docs/DATA_MODEL.md, "Stock trades"), kept beside the holdings. Only
 * Indian stocks uses them, so nothing loads until that page calls {@link use}.
 */
@Injectable({ providedIn: 'root' })
export class StockTradesService {
  private readonly supabase = inject(SUPABASE);
  private readonly auth = inject(AuthService);
  private readonly refresher = inject(RefreshService);

  readonly entries = signal<StockTrade[]>([]);
  /** Trade symbols mapped to the symbol in the holdings, the same for every portfolio. */
  readonly mappings = signal<StockSymbolMapping[]>([]);
  /** The holding symbol by trade symbol. */
  readonly symbolMap = computed<ReadonlyMap<string, string>>(
    () => new Map(this.mappings().map((m) => [m.trade_symbol, m.holding_symbol])),
  );
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly loaded = signal(false);
  private readonly wanted = signal(false);
  /** Bumped on sign-out so a load still in flight does not bring the data back. */
  private session = 0;

  constructor() {
    effect(() => {
      this.refresher.tick();
      if (!this.auth.isSignedIn()) {
        this.session++;
        this.entries.set([]);
        this.mappings.set([]);
        this.error.set(null);
        this.loaded.set(false);
      } else if (this.wanted()) {
        void this.refresher.track(this.load());
      }
    });
  }

  /** Loads the trades now and on every refresh from here on. */
  use(): void {
    this.wanted.set(true);
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const session = this.session;
    const [{ data, error }, mappings] = await Promise.all([
      this.loadAll(),
      this.supabase.from('stock_symbol_map').select('*').order('trade_symbol'),
    ]);
    this.loading.set(false);
    if (session !== this.session) return;
    if (error || !data || mappings.error) {
      this.error.set('Could not load your stock trades.');
      return;
    }
    this.entries.set(data);
    this.mappings.set(mappings.data);
    this.loaded.set(true);
    this.refresher.markUpdated();
  }

  /** The API returns at most 1,000 rows, so read in pages (`id` keeps their order stable). */
  private async loadAll() {
    const data: StockTrade[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const result = await this.supabase
        .from('stock_trades')
        .select('*')
        .order('entry_date', { ascending: false })
        .order('symbol')
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (result.error) return { data: null, error: result.error };
      data.push(...result.data);
      if (result.data.length < pageSize) return { data, error: null };
    }
  }

  async save(row: StockTradeInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('stock_trades');
    const { error } = id
      ? await table.update(withoutPortfolio(row)).eq('id', id)
      : await table.insert(row);
    return this.afterWrite(error);
  }

  /**
   * Adds the rows with a new id and updates those with a saved one, in one statement: all of
   * them are saved, or none.
   */
  async importMany(rows: (StockTradeInput & { id: string })[]): Promise<WriteError> {
    const { error } = await this.supabase.from('stock_trades').upsert(rows);
    return this.afterWrite(error);
  }

  async remove(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('stock_trades').delete().eq('id', id);
    return this.afterWrite(error);
  }

  async saveMapping(row: StockSymbolMappingInput, id?: string): Promise<WriteError> {
    const table = this.supabase.from('stock_symbol_map');
    const { error } = id ? await table.update(row).eq('id', id) : await table.insert(row);
    return this.afterWrite(error, 'This trade symbol is already mapped.');
  }

  async removeMapping(id: string): Promise<WriteError> {
    const { error } = await this.supabase.from('stock_symbol_map').delete().eq('id', id);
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
