import { stockKey, tradeAmount } from '../../core/calc/stock-trades';
import type { StockTrade } from '../../core/data/stock-trades.service';
import { CsvColumn } from '../../shared/format/csv';
import { formatMoney } from '../../shared/format/money';

/** One Indian stock trade in the list. */
export interface StockTradeRow {
  id: string;
  /** Today's symbol. */
  symbol: string;
  /** The symbol on the trade when the stock has been renamed since, or null. */
  tradedAs: string | null;
  entry_date: string;
  side: string;
  quantity: number;
  price: number;
  amount: number;
  portfolio: string;
  trade: StockTrade;
}

export function buildTradeRows(
  trades: readonly StockTrade[],
  portfolioNames: ReadonlyMap<string, string>,
  currentNames: ReadonlyMap<string, string>,
): StockTradeRow[] {
  return trades.map((trade) => ({
    id: trade.id,
    ...tradeSymbols(trade, currentNames),
    entry_date: trade.entry_date,
    side: trade.side,
    quantity: trade.quantity,
    price: trade.price,
    amount: tradeAmount(trade),
    portfolio: portfolioNames.get(trade.portfolio_id) ?? '',
    trade,
  }));
}

function tradeSymbols(trade: StockTrade, currentNames: ReadonlyMap<string, string>) {
  const symbol = currentNames.get(stockKey(trade)) ?? trade.symbol;
  return { symbol, tradedAs: symbol === trade.symbol ? null : trade.symbol };
}

export function sideLabel(side: string): string {
  return side === 'sell' ? 'Sell' : 'Buy';
}

/** At least 2 decimals, and all of the 4 a trade price can have. */
export function tradePrice(price: number): string {
  const decimals = price.toString().split('.')[1]?.length ?? 0;
  return formatMoney(price, 'INR', { digits: Math.max(2, decimals) });
}

export const TRADE_CSV_COLUMNS: readonly CsvColumn<StockTradeRow>[] = [
  { header: 'Portfolio', value: (r) => r.portfolio },
  { header: 'Symbol', value: (r) => r.symbol },
  { header: 'Traded as', value: (r) => r.trade.symbol },
  { header: 'Date', value: (r) => r.entry_date },
  { header: 'Side', value: (r) => sideLabel(r.side) },
  { header: 'Quantity', value: (r) => r.quantity },
  { header: 'Price', value: (r) => r.price },
  { header: 'Amount', value: (r) => r.amount },
];
