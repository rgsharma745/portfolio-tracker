import { Injectable, inject } from '@angular/core';
import { SUPABASE } from './supabase.client';

const EQUITY_TABLES = [
  'equity_securities',
  'equity_grants',
  'equity_schedule',
  'equity_events',
  'espp_wallets',
  'espp_offerings',
  'espp_wallet_entries',
  'espp_purchases',
  'equity_sales',
  'equity_sale_lots',
] as const;

/** Every table that holds the owner's own data (market data is shared and re-fetchable). */
export const EXPORT_TABLES = [
  'portfolios',
  'mf_holdings',
  'mf_transactions',
  'stock_holdings',
  'stock_trades',
  'stock_symbol_map',
  'us_syncs',
  'us_sync_holdings',
  'foreign_wallet_movements',
  'foreign_trades',
  'foreign_holding_adjustments',
  'foreign_companies',
  ...EQUITY_TABLES,
  'savings_accounts',
  'pf_companies',
  'pf_entries',
  'ppf_entries',
  'nps_holdings',
  'nps_contributions',
  'fixed_deposits',
  'insurance_policies',
  'insurance_payments',
  'dividends',
  'credit_cards',
  'card_bills',
  'expense_categories',
  'expense_budgets',
  'recurring_expenses',
  'expense_entries',
  'portfolio_snapshots',
  'settings',
] as const;

type ExportRelation = Exclude<(typeof EXPORT_TABLES)[number], (typeof EQUITY_TABLES)[number]>;

const PAGE_SIZE = 500;
const FOREIGN_COLUMNS = 'id,owner_id,portfolio_id,currency,entry_date,side,amount::text';
/** Tables whose amounts are exported as text, to keep every decimal. The others use `*`. */
const EXACT_COLUMNS: Partial<Record<ExportRelation, string>> = {
  foreign_trades: `${FOREIGN_COLUMNS},market,symbol,sequence_no,quantity::text,price::text,commission::text`,
  foreign_wallet_movements: `${FOREIGN_COLUMNS},inr_amount::text,gst::text,tcs::text,bank_fee::text,exchange_rate::text,symbol,name,gross_amount::text,tax_withheld::text`,
  foreign_holding_adjustments: 'id,owner_id,portfolio_id,symbol,effective_on,kind,quantity::text',
};

export interface DataExport {
  exported_at: string;
  tables: Record<(typeof EXPORT_TABLES)[number], unknown[]>;
}

/** Builds a JSON copy of all the owner's data for download (Settings › Export). */
@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly supabase = inject(SUPABASE);

  /** Returns the export, or null if any table could not be read. */
  async exportAll(now = new Date()): Promise<DataExport | null> {
    const relations = EXPORT_TABLES.filter(
      (table): table is ExportRelation => !(EQUITY_TABLES as readonly string[]).includes(table),
    );
    const [equity, ...results] = await Promise.all([
      this.supabase.rpc('export_equity_ledger'),
      ...relations.map((table) => this.exportTable(table)),
    ]);
    if (equity.error || !equity.data || results.some((r) => r.error)) return null;
    const tables = {
      ...Object.fromEntries(relations.map((table, i) => [table, results[i].data ?? []])),
      ...(equity.data as Pick<DataExport['tables'], (typeof EQUITY_TABLES)[number]>),
    } as DataExport['tables'];
    return { exported_at: now.toISOString(), tables };
  }

  /** The API returns at most 1,000 rows, so read in pages (`id` keeps their order stable). */
  private async exportTable(table: ExportRelation) {
    const data: unknown[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await this.supabase
        .from(table)
        .select(EXACT_COLUMNS[table] ?? '*')
        .order('id')
        .range(offset, offset + PAGE_SIZE - 1);
      if (page.error) return page;
      data.push(...page.data);
      if (page.data.length < PAGE_SIZE) return { data, error: null };
    }
  }
}
