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

/** The broker's own IDs, kept as text; null when the file has none. */
export type TradeIds = Pick<
  StockTrade,
  'instrument_id' | 'trade_id' | 'order_id' | 'external_trade_type'
>;

export interface StockTradeCsvRow {
  symbol: string;
  /** `YYYY-MM-DD`. */
  entry_date: string;
  side: TradeSide;
  quantity: number;
  price: number;
  ids: TradeIds;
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
  /** The saved trade that gets this row's IDs, because it was saved without any. */
  fillId: string | null;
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

/** Saved when the file has them. Its other columns, such as client_id, are never kept. */
const ID_HEADERS = ['instrument_id', 'trade_id', 'order_id', 'external_trade_type'] as const;
const MAX_ID_LENGTH = 64;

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
  const idColumns = ID_HEADERS.map((name) => findColumns(headers, [name])?.[0] ?? null);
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
      const ids = idColumns.map((index) => (index === null ? '' : cells[index].trim()));
      if (row) rows.push({ ...row, ids: readIds(ids, number) });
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
function readRow(
  values: string[],
  row: number,
  today: string,
): Omit<StockTradeCsvRow, 'ids'> | null {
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

/** In the order of {@link ID_HEADERS}. */
function readIds(values: string[], row: number): TradeIds {
  const [instrument_id, trade_id, order_id, external_trade_type] = values.map((text, i) => {
    if (/^\d(?:\.\d+)?E\+\d+$/i.test(text)) {
      throw new Error(
        `CSV row ${row} has a shortened ${ID_HEADERS[i]} (${text}), so use the file as downloaded, not saved again from a spreadsheet`,
      );
    }
    if (text.length > MAX_ID_LENGTH) {
      throw new Error(
        `CSV row ${row} needs at most ${MAX_ID_LENGTH} characters for ${ID_HEADERS[i]}`,
      );
    }
    return text || null;
  });
  return { instrument_id, trade_id, order_id, external_trade_type };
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
 * Marks the rows already saved in the portfolio. Every row of the file is a trade of its own,
 * even with the same IDs and values as another, so matches are counted: two equal rows against
 * one saved trade are one saved and one new. Rows match on order ID and trade ID first, which
 * still works after the saved trade is edited, and otherwise on their values.
 */
export function planTradeImport(
  rows: readonly StockTradeCsvRow[],
  entries: readonly StockTrade[],
  portfolioId: string | null,
  choices: ImportChoices<number>,
): PlannedTrade[] {
  const shared = sharedIds(rows);
  const rowIds = rows.map(({ ids }) => {
    const id = idKey(ids);
    return id !== null && shared.has(id) ? null : id;
  });
  const fileIds = new Set(rowIds);
  const byId = new Map<string, StockTrade[]>();
  const byValue = new Map<string, StockTrade[]>();
  for (const entry of entries) {
    if (entry.portfolio_id !== portfolioId) continue;
    const id = idKey(entry);
    // Trades this file names by ID are kept apart, so a row without IDs cannot take their place.
    if (id !== null && fileIds.has(id)) addTo(byId, id, entry);
    else addTo(byValue, tradeKey(entry), entry);
  }
  return rows.map((row, index) => {
    const id = rowIds[index];
    const sameId = id === null ? undefined : byId.get(id)?.pop();
    const match = sameId ?? takeMatch(byValue.get(tradeKey(row)), id !== null);
    const saved = match !== null;
    const fillId = id !== null && !sameId && match ? match.id : null;
    return { ...row, index, saved, fillId, included: choices.get(index) ?? !saved };
  });
}

function addTo(groups: Map<string, StockTrade[]>, key: string, trade: StockTrade): void {
  const group = groups.get(key);
  if (group) group.push(trade);
  else groups.set(key, [trade]);
}

/** IDs on rows that are different trades, such as a placeholder 0. They name no single trade. */
function sharedIds(rows: readonly StockTradeCsvRow[]): Set<string> {
  const values = new Map<string, string>();
  const shared = new Set<string>();
  for (const row of rows) {
    const id = idKey(row.ids);
    if (id === null) continue;
    const key = tradeKey(row);
    if ((values.get(id) ?? key) !== key) shared.add(id);
    values.set(id, key);
  }
  return shared;
}

/** Takes an equal saved trade out of the list. A row with IDs only takes one without any. */
function takeMatch(equal: StockTrade[] | undefined, hasIds: boolean): StockTrade | null {
  const index = equal?.findIndex((trade) => !hasIds || idKey(trade) === null) ?? -1;
  return index < 0 ? null : (equal?.splice(index, 1)[0] ?? null);
}

/** Whether a row adds its IDs to a saved trade; a saved row that is ticked is a new trade. */
export function fillsIds(row: PlannedTrade): boolean {
  return !row.included && row.fillId !== null;
}

/** The ticked rows as new trades, and the saved trades that get their IDs. */
export function toTradeInputs(
  plan: readonly PlannedTrade[],
  portfolioId: string,
): (StockTradeInput & { id: string })[] {
  return plan
    .filter((row) => row.included || fillsIds(row))
    .map((row) => ({
      id: row.included ? crypto.randomUUID() : (row.fillId ?? ''),
      portfolio_id: portfolioId,
      symbol: row.symbol,
      entry_date: row.entry_date,
      side: row.side,
      quantity: row.quantity,
      price: row.price,
      ...row.ids,
    }));
}

function idKey({ order_id, trade_id }: Pick<TradeIds, 'order_id' | 'trade_id'>): string | null {
  return order_id && trade_id ? JSON.stringify([order_id, trade_id]) : null;
}

function tradeKey(
  t: Pick<StockTrade, 'symbol' | 'entry_date' | 'side' | 'quantity' | 'price'>,
): string {
  return JSON.stringify([t.symbol, t.entry_date, t.side, t.quantity, t.price]);
}
