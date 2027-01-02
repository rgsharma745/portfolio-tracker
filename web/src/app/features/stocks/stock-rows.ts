import { Valuation, dayChangePercent, inPortfolios, sumValuations } from '../../core/calc/common';
import { LeftOutReason, LeftOutStock, StockReturns, stockKey } from '../../core/calc/stock-trades';
import { Market, PriceQuotes, valueStockHolding } from '../../core/calc/stocks';
import type { StockHolding } from '../../core/data/holdings.service';
import { CsvColumn } from '../../shared/format/csv';
import { Currency } from '../../shared/format/money';
import { formatUnits } from '../../shared/format/number';

/** One stock in the list, in the display currency, with the INR value alongside. */
export interface StockRow {
  id: string;
  name: string;
  symbol: string;
  companyName: string | null;
  portfolio: string;
  currency: Currency;
  quantity: number;
  avgPrice: number | null;
  invested: number | null;
  commission: number | null;
  price: number | null;
  priceDate: string | null;
  value: number | null;
  /** INR value, shown under a USD value. */
  valueInr: number | null;
  pl: number | null;
  plPercent: number | null;
  dayChange: number | null;
  /** Today's move in percent: the price against the previous close. */
  dayChangePercent: number | null;
  stale: boolean;
  /** From the trades, as a fraction; null unless they match the shares held. */
  xirr: number | null;
  /** Says how the trades and the holding differ in shares, or null. */
  shareWarning: string | null;
  valuation: Valuation;
  holding: StockHolding;
}

interface StockRowOptions {
  prices: PriceQuotes;
  usdInr: number | null;
  portfolioNames: ReadonlyMap<string, string>;
  portfolioIds: readonly string[];
  today: string;
  market: Market;
  inInr: boolean;
  fundingRates?: ReadonlyMap<string, number>;
}

/**
 * Rows for one market tab. US stocks show in USD unless `inInr` is set (the toggle); Indian
 * stocks are always INR. The wallet rate converts cost, and the market rate converts quotes.
 */
export function buildStockRows(
  holdings: readonly StockHolding[],
  options: StockRowOptions,
): StockRow[] {
  const { prices, usdInr, portfolioNames, portfolioIds, today, market, inInr, fundingRates } =
    options;
  return inPortfolios(holdings, portfolioIds)
    .filter((h) => h.market === market)
    .map((h) => {
      const fundingRate = fundingRates?.get(h.portfolio_id);
      const v = valueStockHolding(h, prices, usdInr, today, fundingRate);
      const shown = inInr ? v.inr : v.native;
      const currency: Currency = inInr ? 'INR' : v.currency;
      const costRate = inInr && v.currency === 'USD' ? (fundingRate ?? usdInr) : 1;
      const commission =
        h.buy_commission == null || costRate === null ? null : h.buy_commission * costRate;
      return {
        id: h.id,
        name: h.symbol,
        symbol: h.symbol,
        companyName: h.name,
        portfolio: portfolioNames.get(h.portfolio_id) ?? '',
        currency,
        quantity: h.quantity,
        avgPrice: h.avg_price === null || costRate === null ? null : h.avg_price * costRate,
        invested: costRate === null ? null : shown.invested - (commission ?? 0),
        commission,
        price: shown.price,
        priceDate: shown.priceDate,
        value: shown.value,
        valueInr: v.inr.value,
        pl: shown.pl,
        plPercent: shown.plPercent,
        dayChange: shown.dayChange,
        dayChangePercent: dayChangePercent(shown.value, shown.dayChange),
        stale: shown.stale,
        xirr: null,
        shareWarning: null,
        valuation: shown,
        holding: h,
      };
    });
}

/** Adds each stock's XIRR, or a warning when its trades do not add up to the shares held. */
export function withReturns(rows: readonly StockRow[], returns: StockReturns): StockRow[] {
  return rows.map((row) => {
    const found = returns.stocks.get(stockKey(row.holding));
    if (!found) return row;
    const { tradeShares, heldShares, matches, xirr } = found;
    const shareWarning = matches
      ? null
      : `Trades add up to ${shareCount(tradeShares)}, holdings have ${formatUnits(heldShares)}.`;
    return { ...row, xirr, shareWarning };
  });
}

function shareCount(shares: number): string {
  return `${formatUnits(shares)} ${shares === 1 ? 'share' : 'shares'}`;
}

/** The company name to show under the symbol, unless it only repeats the symbol. */
export function companyLine(row: Pick<StockRow, 'symbol' | 'companyName'>): string | null {
  const company = row.companyName?.trim();
  return company && company.toLowerCase() !== row.symbol.toLowerCase() ? company : null;
}

export function stockRowTotals(rows: readonly StockRow[]) {
  const totals = sumValuations(rows.map((row) => row.valuation));
  const commissions = rows.flatMap((row) =>
    row.value === null || row.commission === null ? [] : [row.commission],
  );
  const commission = commissions.length ? commissions.reduce((sum, fee) => sum + fee, 0) : null;
  return { ...totals, invested: totals.invested - (commission ?? 0), commission };
}

export const STOCK_CSV_COLUMNS: readonly CsvColumn<StockRow>[] = [
  { header: 'Portfolio', value: (r) => r.portfolio },
  { header: 'Symbol', value: (r) => r.symbol },
  { header: 'Name', value: (r) => r.companyName },
  { header: 'Currency', value: (r) => r.currency },
  { header: 'Quantity', value: (r) => r.quantity },
  { header: 'Average price', value: (r) => r.avgPrice },
  { header: 'Invested', value: (r) => r.invested },
  { header: 'Buy commission', value: (r) => r.commission },
  { header: 'Price', value: (r) => r.price },
  { header: 'Price date', value: (r) => r.priceDate },
  { header: 'Current value', value: (r) => r.value },
  { header: 'Current value (INR)', value: (r) => r.valueInr },
  { header: 'P&L', value: (r) => r.pl },
  { header: 'P&L %', value: (r) => r.plPercent },
  { header: 'Today', value: (r) => r.dayChange },
];

/** Indian stocks have no buy commission, and their trades give an XIRR. */
export const INDIA_CSV_COLUMNS: readonly CsvColumn<StockRow>[] = [
  ...STOCK_CSV_COLUMNS.filter(({ header }) => header !== 'Buy commission'),
  { header: 'XIRR %', value: (r) => (r.xirr === null ? null : r.xirr * 100) },
];

const LEFT_OUT_REASONS: readonly { reason: LeftOutReason; text: string }[] = [
  { reason: 'not-held', text: 'Not in your holdings, and trades do not add up to zero' },
  { reason: 'shares-differ', text: 'Trades and holdings have different share counts' },
  { reason: 'no-trades', text: 'In your holdings, but no trades' },
  { reason: 'no-price', text: 'No price yet' },
];

/**
 * Names every stock the overall XIRR leaves out, one line per reason. With portfolio names, each
 * stock also gets its portfolio, because two portfolios can leave out the same symbol.
 */
export function leftOutWarning(
  stocks: readonly LeftOutStock[],
  portfolioNames: ReadonlyMap<string, string> | null,
): string {
  const label = ({ symbol, portfolio_id }: LeftOutStock) => {
    const portfolio = portfolioNames?.get(portfolio_id);
    return portfolio ? `${symbol} (${portfolio})` : symbol;
  };
  return LEFT_OUT_REASONS.flatMap(({ reason, text }) => {
    const names = stocks.filter((stock) => stock.reason === reason).map(label);
    if (!names.length) return [];
    return [`${text}: ${names.sort((a, b) => a.localeCompare(b)).join(', ')}.`];
  }).join('\n');
}
