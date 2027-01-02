import { mappedSymbol } from '../../core/calc/stock-trades';
import type {
  StockSymbolMapping,
  StockSymbolMappingInput,
} from '../../core/data/stock-trades.service';
import { FormErrors, onlyErrors } from '../../shared/format/validation';
import { symbolError } from './stock-trade-form';

export interface SymbolMapForm {
  tradeSymbol: string;
  holdingSymbol: string;
}

/** Checks a mapping against the saved ones, leaving out the one being edited. */
export function validateSymbolMapForm(
  form: SymbolMapForm,
  mappings: readonly StockSymbolMapping[],
  editingId: string | null,
): { errors: FormErrors<SymbolMapForm>; value: StockSymbolMappingInput | null } {
  const trade = form.tradeSymbol.trim().toUpperCase();
  const holding = form.holdingSymbol.trim().toUpperCase();
  const others = new Map(
    mappings.filter(({ id }) => id !== editingId).map((m) => [m.trade_symbol, m.holding_symbol]),
  );
  const taken = others.has(trade) ? `${trade} is already mapped.` : undefined;
  const errors = onlyErrors<SymbolMapForm>({
    tradeSymbol: symbolError(trade) ?? taken,
    holdingSymbol: symbolError(holding) ?? targetError(trade, holding, others),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return { errors: {}, value: { trade_symbol: trade, holding_symbol: holding } };
}

function targetError(
  trade: string,
  holding: string,
  others: ReadonlyMap<string, string>,
): string | undefined {
  if (holding === trade) return 'Choose a different symbol from the trade symbol.';
  return mappedSymbol(holding, others) === trade
    ? `${holding} is already mapped to ${trade}.`
    : undefined;
}
