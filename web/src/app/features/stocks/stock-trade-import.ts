import type { StockTrade, StockTradeInput } from '../../core/data/stock-trades.service';
import {
  CsvColumn,
  csvErrorSummary,
  csvRecords,
  findColumns,
  foundHeaders,
  readCsvDate,
  readNumber,
  readRounded,
} from '../../shared/format/csv';
import type { ImportChoices } from '../../shared/ui/import-check';
import { isStockSymbol } from './stock-form';

export type TradeSide = 'buy' | 'sell';

export interface StockTradeCsvRow {
  symbol: string;
  /** `YYYY-MM-DD`. */
  entry_date: string;
  side: TradeSide;
  quantity: number;
  price: number;
}

export interface StockTradeCsv {
  rows: StockTradeCsvRow[];
  /** Rows left out because their segment is not EQ. */
  otherSegments: number;
}

export interface PlannedTrade extends StockTradeCsvRow {
  /** Position in the file, from 0. */
  index: number;
  /** Already saved in the portfolio. */
  saved: boolean;
  /** Ticked: new rows unless unticked, saved rows only when chosen. */
  included: boolean;
}

const HEADERS = [
  'segment',
  'tradingsymbol',
  'quantity',
  'price',
  'order_execution_time',
  'trade_type',
] as const;

/** Header row of the template, for `toCsv` with no rows. */
export const TRADE_TEMPLATE: readonly CsvColumn<never>[] = HEADERS.map((header) => ({
  header,
  value: () => null,
}));

/** The time of day after a date, which is not kept. */
const TIME = /[T\s]+\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]m)?$/i;

export function parseStockTradeCsv(text: string, today: string): StockTradeCsv {
  const [header, ...records] = csvRecords(text.replace(/^\uFEFF/, ''));
  const headers = header?.cells ?? [];
  const columns = findColumns(headers, HEADERS);
  if (!columns) {
    throw new Error(`${foundHeaders(headers)} Use one column each for ${HEADERS.join(', ')}.`);
  }
  if (!records.length) throw new Error('The CSV contains no trades.');
  const rows: StockTradeCsvRow[] = [];
  const errors: string[] = [];
  let otherSegments = 0;
  for (const { cells, number } of records) {
    try {
      if (cells.length !== headers.length) {
        throw new Error(`CSV row ${number} has the wrong number of columns`);
      }
      const row = readRow(
        columns.map((index) => cells[index].trim()),
        number,
        today,
      );
      if (row) rows.push(row);
      else otherSegments++;
    } catch (error) {
      errors.push(`${(error as Error).message}.`);
    }
  }
  if (errors.length) throw new Error(csvErrorSummary(errors));
  if (!rows.length) throw new Error('The CSV contains no EQ trades.');
  return { rows, otherSegments };
}

/** One trade, or null for a segment other than EQ. */
function readRow(values: string[], row: number, today: string): StockTradeCsvRow | null {
  const [segment, symbolText, quantity, price, time, sideText] = values;
  if (!segment) throw new Error(`CSV row ${row} needs a segment`);
  if (segment.toUpperCase() !== 'EQ') return null;
  const symbol = symbolText.toUpperCase();
  if (!isStockSymbol(symbol)) {
    throw new Error(`CSV row ${row} needs an NSE symbol in tradingsymbol`);
  }
  const side = sideText.toLowerCase();
  if (side !== 'buy' && side !== 'sell') {
    throw new Error(`CSV row ${row} needs buy or sell for trade_type`);
  }
  return {
    symbol,
    entry_date: readDate(time, row, today),
    side,
    quantity: readQuantity(quantity, row),
    price: readPrice(price, side, row),
  };
}

/** Day first, or `YYYY-MM-DD`. */
function readDate(text: string, row: number, today: string): string {
  const date = readCsvDate(text.replace(TIME, ''));
  if (!date) {
    throw new Error(`CSV row ${row} needs order_execution_time as DD-MM-YYYY or YYYY-MM-DD`);
  }
  if (date > today) throw new Error(`CSV row ${row} has a date in the future`);
  return date;
}

function readQuantity(text: string, row: number): number {
  const quantity = readNumber(text, 4, row, 'quantity');
  if (quantity === 0) throw new Error(`CSV row ${row} needs more than zero for quantity`);
  return quantity;
}

/** An average price can have many decimals, so it is rounded to the 4 that are saved. */
function readPrice(text: string, side: TradeSide, row: number): number {
  const price = readRounded(text, 4, row, 'price');
  // Only a buy at exactly zero is free shares (bonus or split), not a price that rounds to it.
  const free = side === 'buy' && !/[1-9]/.test(text);
  if (price === 0 && !free) throw new Error(`CSV row ${row} needs more than zero for price`);
  return price;
}

/**
 * Marks the rows already saved in the portfolio. The file has no trade id and two equal fills
 * are valid, so matches are counted: two equal rows against one saved trade are one saved and
 * one new.
 */
export function planTradeImport(
  rows: readonly StockTradeCsvRow[],
  entries: readonly StockTrade[],
  portfolioId: string | null,
  choices: ImportChoices<number>,
): PlannedTrade[] {
  const unmatched = new Map<string, number>();
  for (const entry of entries) {
    if (entry.portfolio_id !== portfolioId) continue;
    const key = tradeKey(entry);
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
  }
  return rows.map((row, index) => {
    const key = tradeKey(row);
    const left = unmatched.get(key) ?? 0;
    const saved = left > 0;
    if (saved) unmatched.set(key, left - 1);
    return { ...row, index, saved, included: choices.get(index) ?? !saved };
  });
}

export function toTradeInputs(
  plan: readonly PlannedTrade[],
  portfolioId: string,
): StockTradeInput[] {
  return plan
    .filter((row) => row.included)
    .map(({ symbol, entry_date, side, quantity, price }) => ({
      portfolio_id: portfolioId,
      symbol,
      entry_date,
      side,
      quantity,
      price,
    }));
}

function tradeKey(
  t: Pick<StockTrade, 'symbol' | 'entry_date' | 'side' | 'quantity' | 'price'>,
): string {
  return JSON.stringify([t.symbol, t.entry_date, t.side, t.quantity, t.price]);
}
