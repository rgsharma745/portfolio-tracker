import type { IndianStockImportRow } from '../../core/data/holdings.service';
import type { KiteHolding } from '../../core/data/kite.service';
import { isStockSymbol } from './stock-form';

export interface KiteImport {
  rows: IndianStockImportRow[];
  /** Problems that stop the import. */
  error: string | null;
}

/**
 * Zerodha holdings to import rows. Quantity includes T1 shares (bought, not yet delivered),
 * as Kite's Holdings page does; a holding with no shares is skipped. Cost is quantity times
 * Kite's average price, so invested matches what the CSV export reports.
 */
export function kiteToImportRows(holdings: readonly KiteHolding[]): KiteImport {
  const rows: IndianStockImportRow[] = [];
  const seen = new Set<string>();
  for (const holding of holdings) {
    const symbol = holding.tradingsymbol.trim().toUpperCase();
    const quantity = round(holding.quantity + holding.t1_quantity, 4);
    if (quantity <= 0) continue;
    if (!isStockSymbol(symbol)) {
      return failure(`Zerodha returned a symbol the app cannot store: ${symbol || '(blank)'}.`);
    }
    if (seen.has(symbol)) return failure(`Zerodha returned ${symbol} more than once.`);
    if (!Number.isFinite(holding.average_price) || holding.average_price < 0) {
      return failure(`Zerodha returned an invalid average cost for ${symbol}.`);
    }
    seen.add(symbol);
    const avg_price = round(holding.average_price, 4);
    rows.push({ symbol, quantity, avg_price, invested: round(quantity * avg_price, 2) });
  }
  if (!rows.length) return failure('This Zerodha account has no holdings to import.');
  return { rows, error: null };
}

function failure(error: string): KiteImport {
  return { rows: [], error };
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}
