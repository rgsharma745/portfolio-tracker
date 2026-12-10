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
  symbol?: string;
  quantity?: string;
  price?: string;
  commission?: string;
  inr_amount?: string;
  gst?: string | null;
  tcs?: string | null;
  bank_fee?: string | null;
  exchange_rate?: string;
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

  async list(ledger: 'wallet' | 'trades'): Promise<ForeignEntry[] | null> {
    const base = 'id, portfolio_id, entry_date, side, amount::text' as const;
    const data: ForeignEntry[] = [];
    for (let offset = 0; ; offset += 500) {
      const query =
        ledger === 'wallet'
          ? this.db
              .from('foreign_wallet_movements')
              .select(
                `${base}, inr_amount::text, gst::text, tcs::text, bank_fee::text, exchange_rate::text`,
              )
              .order('entry_date', { ascending: false })
              .order('id')
          : this.db
              .from('foreign_trades')
              .select(`${base}, symbol, quantity::text, price::text, commission::text`)
              .order('entry_date', { ascending: false })
              .order('sequence_no', { ascending: false })
              .order('id');
      const page = await query.range(offset, offset + 499);
      if (page.error) return null;
      data.push(...page.data);
      if (page.data.length < 500) {
        return data;
      }
    }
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
