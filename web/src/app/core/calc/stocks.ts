import { Currency } from '../../shared/format/money';
import {
  Quote,
  Totals,
  Valuation,
  convertValuation,
  inPortfolios,
  plPercent,
  sumValuations,
  valueHolding,
} from './common';

/**
 * Stocks: value = quantity * last close in the stock's own currency; P&L and day change as
 * for funds. USD market values convert at the latest USDINR rate. A wallet funding rate can
 * be supplied separately for cost. INR day change uses today's quote only.
 */

export type Market = 'IN' | 'US';

export interface StockHoldingInput {
  portfolio_id: string;
  market: string;
  symbol: string;
  currency: string;
  quantity: number;
  invested: number;
}

export interface PriceRow {
  market: string;
  symbol: string;
  close: number;
  price_date: string;
  prev_close: number | null;
}

export interface FxRow {
  pair: string;
  rate: number;
  rate_date: string;
  prev_rate: number | null;
}

export type PriceQuotes = ReadonlyMap<string, Quote>;

export function quoteKey(market: string, symbol: string): string {
  return `${market}:${symbol}`;
}

/** Indexes listed quotes by market and ticker. */
export function priceQuotes(rows: readonly PriceRow[]): PriceQuotes {
  return new Map(
    rows.map((r) => [
      quoteKey(r.market, r.symbol),
      { price: r.close, date: r.price_date, prevPrice: r.prev_close },
    ]),
  );
}

/** The USDINR rate from `fx_latest`, or null if the job has not stored one yet. */
export function usdInrRate(rows: readonly FxRow[]): number | null {
  return rows.find((r) => r.pair === 'USDINR')?.rate ?? null;
}

/** Converts an amount to INR; null when it is in USD and there is no rate. */
export function toInr(amount: number, currency: Currency, usdInr: number | null): number | null {
  if (currency === 'INR') return amount;
  return usdInr === null ? null : amount * usdInr;
}

/** Weights each recorded funding rate by the USD it credited to its portfolio. */
export function walletFundingRates(
  credits: readonly { portfolio_id: string; amount: number; exchange_rate: number | null }[],
): ReadonlyMap<string, number> {
  const totals = new Map<string, { usd: number; converted: number }>();
  for (const credit of credits) {
    if (credit.exchange_rate === null || credit.amount <= 0) continue;
    const total = totals.get(credit.portfolio_id) ?? { usd: 0, converted: 0 };
    total.usd += credit.amount;
    total.converted += credit.amount * credit.exchange_rate;
    totals.set(credit.portfolio_id, total);
  }
  return new Map(Array.from(totals, ([id, total]) => [id, total.converted / total.usd]));
}

/** Original INR and USD amounts for wallet deposits in the selected portfolios. */
export function foreignDeposited(
  credits: readonly {
    portfolio_id: string;
    side: string;
    amount: number;
    inr_amount: number | null;
  }[],
  ids: readonly string[],
): { usd: number; inr: number } {
  const totals = { usd: 0, inr: 0 };
  for (const credit of inPortfolios(credits, ids)) {
    if (credit.side !== 'deposit') continue;
    totals.usd += credit.amount;
    totals.inr += credit.inr_amount ?? 0;
  }
  return totals;
}

/** USD ledger balances in the selected portfolios, valued using the latest FX quote. */
export function foreignCash(
  rows: readonly { portfolio_id: string | null; balance: number | null }[],
  ids: readonly string[],
  usdInr: number | null,
): { usd: number; inr: number | null; negative: boolean } {
  const wallets = rows.filter((row) => row.portfolio_id !== null && ids.includes(row.portfolio_id));
  const usd = wallets.reduce((sum, row) => sum + (row.balance ?? 0), 0);
  const negative = wallets.some((row) => (row.balance ?? 0) < 0);
  return { usd, inr: usd === 0 ? 0 : toInr(usd, 'USD', usdInr), negative };
}

export interface StockValuation {
  currency: Currency;
  /** In the stock's own currency. */
  native: Valuation;
  /** In INR; market values require a USDINR quote for a USD stock. */
  inr: Valuation;
}

export function valueStockHolding(
  holding: StockHoldingInput,
  prices: PriceQuotes,
  usdInr: number | null,
  today: string,
  fundingRate?: number,
): StockValuation {
  const currency = asCurrency(holding.currency);
  const native = valueHolding(
    holding.quantity,
    holding.invested,
    prices.get(quoteKey(holding.market, holding.symbol)),
    today,
  );
  if (currency === 'INR') return { currency, native, inr: native };
  const inr = usdInr === null ? unpriced(native) : convertValuation(native, usdInr);
  if (fundingRate !== undefined) {
    inr.invested = holding.invested * fundingRate;
    inr.pl = inr.value === null ? null : inr.value - inr.invested;
    inr.plPercent = inr.pl === null ? null : plPercent(inr.pl, inr.invested);
  }
  return { currency, native, inr };
}

export interface StockTotalsOptions {
  /** Only one market (the India or US tab). Default: both. */
  market?: Market;
  /** Currency of the totals (the USD toggle). Default: INR. */
  currency?: Currency;
}

/** Totals for the holdings in the given portfolios. */
export function stockTotals(
  holdings: readonly StockHoldingInput[],
  prices: PriceQuotes,
  usdInr: number | null,
  portfolioIds: readonly string[],
  today: string,
  options: StockTotalsOptions = {},
): Totals {
  const rows = inPortfolios(holdings, portfolioIds).filter(
    (h) => !options.market || h.market === options.market,
  );
  return sumValuations(
    rows.map((h) => {
      const v = valueStockHolding(h, prices, usdInr, today);
      if (options.currency !== 'USD') return v.inr;
      if (v.currency === 'USD') return v.native;
      return usdInr === null ? unpriced(v.native) : convertValuation(v.native, 1 / usdInr);
    }),
  );
}

function unpriced(v: Valuation): Valuation {
  return { ...v, value: null, pl: null, plPercent: null, dayChange: null, price: null };
}

function asCurrency(currency: string): Currency {
  return currency === 'USD' ? 'USD' : 'INR';
}
