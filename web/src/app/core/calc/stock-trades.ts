import { CashFlow, xirr } from './xirr';

/**
 * Returns from the Indian stock trades (docs/DATA_MODEL.md, "Stock trades"). Trades are kept
 * beside the holdings and never change them, so a stock only gets an XIRR when its trades add
 * up to the shares held.
 */

export interface StockTradeInput {
  portfolio_id: string;
  symbol: string;
  /** `YYYY-MM-DD`. */
  entry_date: string;
  /** buy or sell. */
  side: string;
  quantity: number;
  price: number;
}

export interface TradedHolding {
  portfolio_id: string;
  symbol: string;
  quantity: number;
  /** Today's value, or null without a price. */
  value: number | null;
}

export interface StockReturn {
  /** Bought less sold. */
  tradeShares: number;
  /** In the holdings; 0 when the stock is not there. */
  heldShares: number;
  matches: boolean;
  /** A fraction (0.12 is 12% a year), or null when there is no answer. */
  xirr: number | null;
}

/**
 * Why a stock has no part in the overall XIRR: its trades leave shares that are not held, its
 * trades and holding differ, it is held without trades, or it is held without a price.
 */
export type LeftOutReason = 'not-held' | 'shares-differ' | 'no-trades' | 'no-price';

export interface LeftOutStock {
  portfolio_id: string;
  symbol: string;
  reason: LeftOutReason;
}

export interface StockReturns {
  /** Stocks with trades, by {@link stockKey}. */
  stocks: ReadonlyMap<string, StockReturn>;
  /** Over every stock whose trades match, including fully sold ones. */
  xirr: number | null;
  /** Stocks held or traded that the overall XIRR leaves out. */
  leftOut: readonly LeftOutStock[];
}

/** Shares are kept to 4 decimals; the rest allows for float noise in their sum. */
const SHARE_TOLERANCE = 0.0001 + 1e-9;

export function stockKey(row: { portfolio_id: string; symbol: string }): string {
  return `${row.portfolio_id} ${row.symbol}`;
}

export function tradeAmount(trade: Pick<StockTradeInput, 'quantity' | 'price'>): number {
  return trade.quantity * trade.price;
}

export function stockReturns(
  trades: readonly StockTradeInput[],
  holdings: readonly TradedHolding[],
  today: string,
): StockReturns {
  const held = new Map(holdings.map((holding) => [stockKey(holding), holding]));
  const stocks = new Map<string, StockReturn>();
  const allFlows: CashFlow[] = [];
  const leftOut: LeftOutStock[] = [];
  for (const [key, group] of groupByStock(trades)) {
    const holding = held.get(key);
    const tradeShares = netShares(group);
    const heldShares = holding?.quantity ?? 0;
    const matches = Math.abs(tradeShares - heldShares) <= SHARE_TOLERANCE;
    const value = heldShares === 0 ? 0 : (holding?.value ?? null);
    if (!matches || value === null) {
      const { portfolio_id, symbol } = group[0];
      leftOut.push({ portfolio_id, symbol, reason: leftOutReason(matches, heldShares) });
      stocks.set(key, { tradeShares, heldShares, matches, xirr: null });
      continue;
    }
    const flows = [...group.map(tradeFlow), { date: today, amount: value }];
    allFlows.push(...flows);
    stocks.set(key, { tradeShares, heldShares, matches, xirr: xirr(flows) });
  }
  for (const holding of holdings) {
    if (holding.quantity > 0 && !stocks.has(stockKey(holding))) {
      const { portfolio_id, symbol } = holding;
      leftOut.push({ portfolio_id, symbol, reason: 'no-trades' });
    }
  }
  return { stocks, xirr: xirr(allFlows), leftOut };
}

function leftOutReason(matches: boolean, heldShares: number): LeftOutReason {
  if (matches) return 'no-price';
  return heldShares === 0 ? 'not-held' : 'shares-differ';
}

/** Bought and sold amounts of the given trades. */
export function tradeTotals(trades: readonly StockTradeInput[]): { bought: number; sold: number } {
  const totals = { bought: 0, sold: 0 };
  for (const trade of trades) {
    totals[trade.side === 'sell' ? 'sold' : 'bought'] += tradeAmount(trade);
  }
  return totals;
}

function groupByStock(trades: readonly StockTradeInput[]): Map<string, StockTradeInput[]> {
  const groups = new Map<string, StockTradeInput[]>();
  for (const trade of trades) {
    const key = stockKey(trade);
    const group = groups.get(key);
    if (group) group.push(trade);
    else groups.set(key, [trade]);
  }
  return groups;
}

/** Rounded to the 4 decimals shares are kept in, so adding up many trades leaves no noise. */
function netShares(trades: readonly StockTradeInput[]): number {
  const net = trades.reduce((sum, t) => sum + (t.side === 'sell' ? -t.quantity : t.quantity), 0);
  return Math.round(net * 10_000) / 10_000;
}

/** Money paid in is negative, as in xirr.ts. */
function tradeFlow(trade: StockTradeInput): CashFlow {
  const amount = tradeAmount(trade);
  return { date: trade.entry_date, amount: trade.side === 'sell' ? amount : -amount };
}
