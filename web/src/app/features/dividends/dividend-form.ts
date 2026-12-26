import { DividendMarket, dividendMarket } from '../../core/calc/dividends';
import type { Dividend, DividendInput } from '../../core/data/dividends.service';
import { numberInputText, parseDecimal } from '../../shared/format/number';
import {
  FormErrors,
  nonNegative,
  onlyErrors,
  optionalNonNegative,
} from '../../shared/format/validation';

export const SYMBOL_MAX = 20;

export interface DividendForm {
  portfolioId: string;
  market: DividendMarket;
  symbol: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** ₹ credited. */
  amountInr: string;
  /** $ paid; US only. */
  amountUsd: string;
  /** Optional details of a US dividend, as INDmoney reports them. */
  usdAfterTax: string;
  inrAfterTax: string;
  exchangeRate: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A new row dated today. */
export function emptyDividendForm(
  portfolioId: string,
  today: string,
  market: DividendMarket = 'IN',
): DividendForm {
  return {
    portfolioId,
    market,
    symbol: '',
    date: today,
    amountInr: '',
    amountUsd: '',
    usdAfterTax: '',
    inrAfterTax: '',
    exchangeRate: '',
  };
}

export function dividendFormFrom(d: Dividend): DividendForm {
  return {
    portfolioId: d.portfolio_id,
    market: dividendMarket(d.market),
    symbol: d.symbol,
    date: d.paid_on,
    amountInr: numberInputText(d.amount_inr),
    amountUsd: numberInputText(d.amount_usd),
    usdAfterTax: numberInputText(d.amount_usd_after_tax),
    inrAfterTax: numberInputText(d.amount_inr_after_tax),
    exchangeRate: numberInputText(d.exchange_rate),
  };
}

/** Symbols are stored trimmed and upper-case (the database checks it). */
export function normalizeSymbol(text: string): string {
  return text.trim().toUpperCase();
}

export function symbolError(symbol: string): string | undefined {
  if (!symbol) return 'Enter the stock symbol or ticker used by the exchange.';
  if (symbol.length > SYMBOL_MAX) return `Use at most ${SYMBOL_MAX} characters.`;
  return undefined;
}

function positive(value: number | null, what: string): string | undefined {
  return nonNegative(value, what) ?? (value === 0 ? 'Must be more than zero.' : undefined);
}

/** An optional amount after US tax, which cannot be more than the amount before it. */
function afterTaxError(value: number | null, before: number | null): string | undefined {
  return (
    optionalNonNegative(value) ??
    (value !== null && before !== null && value > before
      ? 'Must not be more than the amount before tax.'
      : undefined)
  );
}

export function validateDividendForm(form: DividendForm): {
  errors: FormErrors<DividendForm>;
  value: DividendInput | null;
} {
  const symbol = normalizeSymbol(form.symbol);
  const isUs = form.market === 'US';
  const inr = parseDecimal(form.amountInr);
  const usd = isUs ? parseDecimal(form.amountUsd) : null;
  const usdAfterTax = isUs ? parseDecimal(form.usdAfterTax) : null;
  const inrAfterTax = isUs ? parseDecimal(form.inrAfterTax) : null;
  const rate = isUs ? parseDecimal(form.exchangeRate) : null;
  const errors = onlyErrors<DividendForm>({
    portfolioId: form.portfolioId ? undefined : 'Choose a portfolio.',
    symbol: symbolError(symbol),
    date: ISO_DATE.test(form.date) ? undefined : 'Pick the date.',
    amountInr: positive(inr, 'the amount'),
    amountUsd: isUs ? positive(usd, 'the amount') : undefined,
    usdAfterTax: afterTaxError(usdAfterTax, usd),
    inrAfterTax: afterTaxError(inrAfterTax, inr),
    exchangeRate: rate === null ? undefined : positive(rate, 'the rate'),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors: {},
    value: {
      portfolio_id: form.portfolioId,
      market: form.market,
      symbol,
      paid_on: form.date,
      amount_inr: inr as number,
      amount_usd: usd,
      amount_usd_after_tax: usdAfterTax,
      amount_inr_after_tax: inrAfterTax,
      exchange_rate: rate,
    },
  };
}

/** ₹ for a dollar amount at today's rate, as a hint (rounded to the paisa), or null. */
export function inrAtRate(amountUsd: string, usdInr: number | null): number | null {
  const usd = parseDecimal(amountUsd);
  if (usd === null || Number.isNaN(usd) || usd <= 0 || usdInr === null) return null;
  return Math.round(usd * usdInr * 100) / 100 || null;
}
