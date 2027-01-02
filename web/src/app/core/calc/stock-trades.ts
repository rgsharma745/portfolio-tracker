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
  /** The broker's ID for the stock, which stays the same when its symbol changes. */
  instrument_id?: string | null;
}

export interface TradedHolding {
  portfolio_id: string;
  symbol: string;
  quantity: number;
  /** Today's value, or null without a price. */
  value: number | null;
}

export interface StockReturn {
  portfolio_id: string;
  /** Today's symbol. */
  symbol: string;
  /** Amounts paid and received over all its trades. */
  bought: number;
  sold: number;
  /** The day of its last trade. */
  lastTrade: string;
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

/**
 * Today's symbol of each traded stock, by the {@link stockKey} of the symbol it was traded under.
 * The owner's own mapping (holding symbol by trade symbol) always wins. Otherwise symbols that
 * share an instrument ID in a portfolio are one renamed stock: the one in the holdings is
 * current, else one the owner mapped to, else the one traded last. Two of them held at once are
 * not a rename, so those keep their own names.
 */
export function currentSymbols(
  trades: readonly StockTradeInput[],
  holdings: readonly Pick<TradedHolding, 'portfolio_id' | 'symbol' | 'quantity'>[],
  symbolMap: ReadonlyMap<string, string> = new Map(),
): ReadonlyMap<string, string> {
  const held = new Set(holdings.filter(({ quantity }) => quantity > 0).map(stockKey));
  const mapped = trades.map((trade) => ({
    ...trade,
    symbol: mappedSymbol(trade.symbol, symbolMap),
  }));
  const targets = new Set(
    mapped.filter(({ symbol }, i) => symbol !== trades[i].symbol).map(stockKey),
  );
  const renamed = new Map<string, string>();
  for (const group of renamedGroups(mapped)) {
    const heldKeys = new Set(group.map(stockKey).filter((key) => held.has(key)));
    if (heldKeys.size > 1) continue;
    const current =
      group.find((trade) => heldKeys.has(stockKey(trade))) ??
      group.find((trade) => targets.has(stockKey(trade))) ??
      group.reduce((a, b) => (b.entry_date > a.entry_date ? b : a));
    for (const trade of group) renamed.set(stockKey(trade), current.symbol);
  }
  return new Map(
    trades.map((trade, i) => {
      const own = mapped[i].symbol;
      const isMapped = own !== trade.symbol;
      return [stockKey(trade), isMapped ? own : (renamed.get(stockKey(trade)) ?? own)];
    }),
  );
}

/** Follows the owner's mapping to its end; a loop leaves the symbol as it is. */
export function mappedSymbol(symbol: string, symbolMap: ReadonlyMap<string, string>): string {
  const seen = new Set<string>();
  let current = symbol;
  for (let next = symbolMap.get(current); next !== undefined; next = symbolMap.get(current)) {
    seen.add(current);
    if (seen.has(next)) return symbol;
    current = next;
  }
  return current;
}

/** Trades grouped by stock, where a shared symbol or instrument ID joins two trades. */
function renamedGroups(trades: readonly StockTradeInput[]): Set<StockTradeInput[]> {
  const groupOf = groupByStock(trades);
  const byInstrument = new Map<string, string>();
  for (const trade of trades) {
    if (!trade.instrument_id) continue;
    const key = stockKey(trade);
    const id = `${trade.portfolio_id} ${trade.instrument_id}`;
    const first = byInstrument.get(id);
    if (first === undefined) {
      byInstrument.set(id, key);
      continue;
    }
    const group = groupOf.get(first) ?? [];
    const other = groupOf.get(key) ?? [];
    if (group === other) continue;
    const joined = [...group, ...other];
    for (const member of joined) groupOf.set(stockKey(member), joined);
  }
  return new Set(groupOf.values());
}

export function stockReturns(
  trades: readonly StockTradeInput[],
  holdings: readonly TradedHolding[],
  today: string,
  symbolMap: ReadonlyMap<string, string> = new Map(),
): StockReturns {
  const held = new Map(holdings.map((holding) => [stockKey(holding), holding]));
  const stocks = new Map<string, StockReturn>();
  const allFlows: CashFlow[] = [];
  const leftOut: LeftOutStock[] = [];
  const names = currentSymbols(trades, holdings, symbolMap);
  const renamed = trades.map((trade) => ({
    ...trade,
    symbol: names.get(stockKey(trade)) ?? trade.symbol,
  }));
  for (const [key, group] of groupByStock(renamed)) {
    const holding = held.get(key);
    const tradeShares = netShares(group);
    const heldShares = holding?.quantity ?? 0;
    const matches = Math.abs(tradeShares - heldShares) <= SHARE_TOLERANCE;
    const value = heldShares === 0 ? 0 : (holding?.value ?? null);
    const { portfolio_id, symbol } = group[0];
    const lastTrade = group.reduce((last, t) => (t.entry_date > last ? t.entry_date : last), '');
    const stock = { portfolio_id, symbol, ...tradeTotals(group), lastTrade };
    if (!matches || value === null) {
      leftOut.push({ portfolio_id, symbol, reason: leftOutReason(matches, heldShares) });
      stocks.set(key, { ...stock, tradeShares, heldShares, matches, xirr: null });
      continue;
    }
    const flows = [...group.map(tradeFlow), { date: today, amount: value }];
    allFlows.push(...flows);
    stocks.set(key, { ...stock, tradeShares, heldShares, matches, xirr: xirr(flows) });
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

/** Stocks with every share sold: their trades add up to zero and none are held. */
export function soldStocks({ stocks }: Pick<StockReturns, 'stocks'>): StockReturn[] {
  return [...stocks.values()].filter(({ matches, heldShares }) => matches && heldShares === 0);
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
