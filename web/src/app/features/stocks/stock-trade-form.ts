import type { StockTrade, StockTradeInput } from '../../core/data/stock-trades.service';
import { numberInputText, parseDecimal } from '../../shared/format/number';
import { FormErrors, nonNegative, onlyErrors } from '../../shared/format/validation';
import { isStockSymbol } from './stock-form';
import type { TradeSide } from './stock-trade-import';

export interface StockTradeForm {
  portfolioId: string;
  symbol: string;
  /** `YYYY-MM-DD`. */
  date: string;
  side: TradeSide;
  quantity: string;
  price: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyTradeForm(portfolioId: string, today: string): StockTradeForm {
  return { portfolioId, symbol: '', date: today, side: 'buy', quantity: '', price: '' };
}

export function tradeFormFrom(trade: StockTrade): StockTradeForm {
  return {
    portfolioId: trade.portfolio_id,
    symbol: trade.symbol,
    date: trade.entry_date,
    side: trade.side === 'sell' ? 'sell' : 'buy',
    quantity: numberInputText(trade.quantity),
    price: numberInputText(trade.price),
  };
}

/** Saved to 4 decimals; more would be rounded without saying so. */
function decimalsError(value: number | null): string | undefined {
  const scaled = (value ?? 0) * 10_000;
  return Math.abs(scaled - Math.round(scaled)) > 1e-4 ? 'Use at most 4 decimals.' : undefined;
}

function quantityError(value: number | null): string | undefined {
  return (
    nonNegative(value, 'the quantity') ??
    (value === 0 ? 'Must be more than zero.' : decimalsError(value))
  );
}

/** Bonus and split shares are a buy at price 0; a sale always has a price. */
function priceError(value: number | null, side: TradeSide): string | undefined {
  return (
    nonNegative(value, 'the price') ??
    (value === 0 && side === 'sell' ? 'Must be more than zero.' : decimalsError(value))
  );
}

export function symbolError(symbol: string): string | undefined {
  if (!symbol) return 'Enter the symbol.';
  return isStockSymbol(symbol) ? undefined : 'Enter the stock symbol used by the exchange.';
}

export function validateTradeForm(form: StockTradeForm): {
  errors: FormErrors<StockTradeForm>;
  value: StockTradeInput | null;
} {
  const symbol = form.symbol.trim().toUpperCase();
  const quantity = parseDecimal(form.quantity);
  const price = parseDecimal(form.price);
  const errors = onlyErrors<StockTradeForm>({
    portfolioId: form.portfolioId ? undefined : 'Choose a portfolio.',
    symbol: symbolError(symbol),
    date: ISO_DATE.test(form.date) ? undefined : 'Pick the date.',
    quantity: quantityError(quantity),
    price: priceError(price, form.side),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors: {},
    value: {
      portfolio_id: form.portfolioId,
      symbol,
      entry_date: form.date,
      side: form.side,
      quantity: quantity as number,
      price: price as number,
    },
  };
}
