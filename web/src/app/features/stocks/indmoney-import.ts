import type { Comparison, ComparisonRow } from '../../core/calc/indmoney';
import type { StockImportRow } from '../../core/data/holdings.service';
import { isStockSymbol } from './stock-form';

/** An INDmoney holding in the import preview. */
export interface IndmoneyImportRow extends ComparisonRow {
  /** What to save, or null when the holding cannot be imported. */
  value: StockImportRow | null;
  /** Whether the row starts ticked. Rows to check by hand do not. */
  byDefault: boolean;
}

export interface IndmoneyImportPlan {
  rows: IndmoneyImportRow[];
  /** Saved holdings INDmoney did not return. */
  missing: { id: string; symbol: string; quantity: string }[];
}

/** Splits a comparison into the holdings to import and the saved ones INDmoney did not return. */
export function indmoneyImportPlan({ rows }: Comparison): IndmoneyImportPlan {
  const symbols = rows.flatMap((row) => (row.broker ? [symbolOf(row)] : []));
  const repeated = new Set(symbols.filter((symbol, i) => symbols.indexOf(symbol) !== i));
  const offered = new Set(symbols);
  return {
    rows: rows.filter(({ broker }) => broker).map((row) => importRow(row, repeated)),
    missing: rows.flatMap(({ broker, tracker }) =>
      broker || !tracker || offered.has(tracker.symbol)
        ? []
        : [{ id: tracker.id, symbol: tracker.symbol, quantity: tracker.quantity }],
    ),
  };
}

/** A saved holding keeps its own spelling (SMPL-B or SMPL.B), so it is updated, not added again. */
function symbolOf({ symbol, tracker }: ComparisonRow): string {
  return tracker?.symbol ?? symbol.trim().toUpperCase();
}

function importRow(row: ComparisonRow, repeated: ReadonlySet<string>): IndmoneyImportRow {
  const symbol = symbolOf(row);
  if (!row.broker || repeated.has(symbol)) return { ...row, value: null, byDefault: false };
  if (!isStockSymbol(symbol)) {
    const notes = [...row.notes, 'The app cannot store this ticker.'];
    return { ...row, notes, value: null, byDefault: false };
  }
  const { quantity, avgPrice, invested } = row.broker;
  const value = {
    symbol,
    quantity: round(quantity, 9),
    avg_price: round(avgPrice, 4),
    invested: round(invested ?? quantity * avgPrice, 2),
  };
  return { ...row, value, byDefault: row.status !== 'ambiguous' };
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}
