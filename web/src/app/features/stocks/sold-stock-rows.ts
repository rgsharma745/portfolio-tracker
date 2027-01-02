import { StockReturn, stockKey } from '../../core/calc/stock-trades';
import { CsvColumn } from '../../shared/format/csv';

/** One fully sold Indian stock. */
export interface SoldStockRow {
  id: string;
  symbol: string;
  /** The day the last shares were sold. */
  soldOn: string;
  bought: number;
  sold: number;
  /** Sold less bought. Named as in the holdings, so Returns filters it the same way. */
  pl: number;
  /** A fraction, or null when it cannot be worked out, such as for a same-day sale. */
  xirr: number | null;
  portfolio: string;
}

export function buildSoldRows(
  stocks: readonly StockReturn[],
  portfolioNames: ReadonlyMap<string, string>,
): SoldStockRow[] {
  return stocks.map((stock) => ({
    id: stockKey(stock),
    symbol: stock.symbol,
    soldOn: stock.lastTrade,
    bought: stock.bought,
    sold: stock.sold,
    pl: stock.sold - stock.bought,
    xirr: stock.xirr,
    portfolio: portfolioNames.get(stock.portfolio_id) ?? '',
  }));
}

export const SOLD_CSV_COLUMNS: readonly CsvColumn<SoldStockRow>[] = [
  { header: 'Portfolio', value: (r) => r.portfolio },
  { header: 'Symbol', value: (r) => r.symbol },
  { header: 'Last sold', value: (r) => r.soldOn },
  { header: 'Bought', value: (r) => r.bought },
  { header: 'Sold', value: (r) => r.sold },
  { header: 'Profit', value: (r) => r.pl },
  { header: 'XIRR %', value: (r) => (r.xirr === null ? null : r.xirr * 100) },
];
