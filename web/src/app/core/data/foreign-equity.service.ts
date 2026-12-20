import { Injectable, inject } from '@angular/core';
import { Json } from '../db.types';
import { HoldingsService } from './holdings.service';
import { SUPABASE } from './supabase.client';

export interface ForeignEntry {
  id: string;
  portfolio_id: string;
  entry_date: string;
  side: string;
  amount: string;
  symbol?: string | null;
  name?: string | null;
  gross_amount?: string | null;
  tax_withheld?: string | null;
  quantity?: string;
  price?: string;
  commission?: string;
  inr_amount?: string | null;
  gst?: string | null;
  tcs?: string | null;
  bank_fee?: string | null;
  exchange_rate?: string | null;
}

export interface ForeignHoldingOverride {
  id: string;
  effective_on: string;
  quantity: string;
  kind: string;
}

export interface ForeignPreview {
  added: number;
  skipped: number[];
  retired: number;
  balance: string;
  positions: Record<string, string>;
}

@Injectable({ providedIn: 'root' })
export class ForeignEquityService {
  private readonly db = inject(SUPABASE);
  private readonly holdings = inject(HoldingsService);

  async list(ledger: 'wallet' | 'trades' | 'dividends'): Promise<ForeignEntry[] | null> {
    const base = 'id, portfolio_id, entry_date, side, amount::text' as const;
    const data: ForeignEntry[] = [];
    for (let offset = 0; ; offset += 500) {
      const query = (() => {
        switch (ledger) {
          case 'trades':
            return this.db
              .from('foreign_trades')
              .select(`${base}, symbol, quantity::text, price::text, commission::text`)
              .order('entry_date', { ascending: false })
              .order('sequence_no', { ascending: false });
          case 'dividends':
            return this.db
              .from('foreign_wallet_movements')
              .select(
                `${base}, symbol, name, gross_amount::text, tax_withheld::text, exchange_rate::text`,
              )
              .eq('side', 'dividend')
              .order('entry_date', { ascending: false });
          case 'wallet':
            return this.db
              .from('foreign_wallet_movements')
              .select(
                `${base}, inr_amount::text, gst::text, tcs::text, bank_fee::text, exchange_rate::text`,
              )
              .neq('side', 'dividend')
              .order('entry_date', { ascending: false });
        }
      })();
      const page = await query.order('id').range(offset, offset + 499);
      if (page.error) return null;
      data.push(...page.data);
      if (page.data.length < 500) {
        return data;
      }
    }
  }

  async holdingOverrides(
    portfolio: string,
    symbol: string,
  ): Promise<ForeignHoldingOverride[] | null> {
    const { data, error } = await this.db
      .from('foreign_holding_adjustments')
      .select('id,effective_on,kind,quantity::text')
      .eq('portfolio_id', portfolio)
      .eq('symbol', symbol)
      .order('effective_on', { ascending: false });
    return error ? null : data;
  }

  async writeHoldingOverride(
    portfolio: string,
    symbol: string,
    adjustment: Json,
    id: string | null,
  ): Promise<string | null> {
    const { error } = await this.db.rpc('write_foreign_holding_adjustment', {
      target_portfolio: portfolio,
      ticker: symbol,
      adjustment,
      adjustment_id: id ?? undefined,
      remove_adjustment: adjustment === null,
    });
    if (error?.code === '23505') return 'This holding already has a manual override on this date.';
    if (error) {
      return error.code === '22023' || error.code === '42501'
        ? error.message
        : 'Could not save the holding override.';
    }
    await this.holdings.load();
    return null;
  }

  async write(request: {
    target_portfolio: string;
    ledger: 'wallet' | 'trades';
    entries: Json[];
    operation: 'add' | 'edit' | 'delete' | 'start' | 'import';
    entry_id?: string;
    include_duplicates?: number[];
    preview?: boolean;
    expected?: Json;
  }): Promise<{ result: ForeignPreview | null; error: string | null }> {
    const { data, error } = await this.db.rpc('write_foreign_ledger', request);
    if (error) {
      return {
        result: null,
        error:
          error.code === '22023' || error.code === '42501'
            ? error.message
            : 'Could not save the foreign-equity ledger.',
      };
    }
    if (!request.preview) await this.holdings.load();
    return { result: data as unknown as ForeignPreview, error: null };
  }
}
