import type { DividendMarket } from '../../core/calc/dividends';
import type { Dividend, DividendInput } from '../../core/data/dividends.service';
import { CsvColumn, csvRecords, readNumber } from '../../shared/format/csv';
import {
  INDMONEY_HEADERS,
  INDMONEY_SHORT_HEADERS,
  afterTaxHoldsTax,
  findColumns,
  readCsvDate,
} from '../../shared/format/indmoney-dividends';
import type { ImportChoices } from '../../shared/ui/import-check';
import { normalizeSymbol, symbolError } from './dividend-form';

/** The app's own template, or the dividend report from Zerodha Console or INDmoney. */
export type DividendCsvSource = 'template' | 'zerodha' | 'indmoney';

export interface DividendCsvRow {
  market: DividendMarket;
  symbol: string;
  /** `YYYY-MM-DD`. */
  paid_on: string;
  amount_inr: number;
  amount_usd: number | null;
  /** INR per USD, from INDmoney; null in other files. */
  exchange_rate: number | null;
  amount_usd_after_tax: number | null;
  amount_inr_after_tax: number | null;
}

export interface DividendCsv {
  source: DividendCsvSource;
  rows: DividendCsvRow[];
  /** INDmoney rows left out because they pay less than a cent or a paisa. */
  zeroRows: number;
}

export interface PlannedDividend extends DividendCsvRow {
  /** Position in the file, from 0. */
  index: number;
  /** Already saved in the portfolio. */
  saved: boolean;
  /** Ticked: new rows unless unticked, saved rows only when chosen. */
  included: boolean;
}

const TEMPLATE_HEADERS = [
  'Market',
  'Symbol',
  'Date received',
  'Amount (INR)',
  'Amount (USD)',
] as const;
const ZERODHA_HEADERS = [
  'Symbol',
  'Ex-date',
  'Qty',
  'Dividend per share',
  'Total dividend',
] as const;

/** Columns that only INDmoney's report fills. */
const NO_TAX_DETAILS = {
  exchange_rate: null,
  amount_usd_after_tax: null,
  amount_inr_after_tax: null,
} as const;

/** Header row of the template, for `toCsv` with no rows. */
export const DIVIDEND_TEMPLATE: readonly CsvColumn<never>[] = TEMPLATE_HEADERS.map((header) => ({
  header,
  value: () => null,
}));

/** Zerodha can end a symbol with `#`, `6` or both; neither is part of the ticker. */
const ZERODHA_SYMBOL_MARK = /(?:#6?|6#?)$/;

const MAX_ERRORS = 5;
const MAX_FOUND_HEADERS = 10;
const MAX_HEADER_LENGTH = 60;

export function parseDividendCsv(text: string): DividendCsv {
  const [header, ...records] = csvRecords(text.replace(/^\uFEFF/, ''));
  const headers = header?.cells ?? [];
  const layout = detectLayout(headers);
  if (!layout) {
    throw new Error(
      `${foundHeaders(headers)} Use one column each for ${TEMPLATE_HEADERS.join(', ')}, Zerodha's ${ZERODHA_HEADERS.join(', ')}, or INDmoney's ${INDMONEY_HEADERS.join(', ')}.`,
    );
  }
  const { source, columns } = layout;
  if (!records.length) throw new Error('The CSV contains no dividends.');
  const holdsTax =
    source === 'indmoney' &&
    afterTaxHoldsTax(
      records.map(({ cells }) => ({
        beforeTax: cells[columns[3]] ?? '',
        afterTax: cells[columns[5]] ?? '',
      })),
    );
  const rows: DividendCsvRow[] = [];
  const errors: string[] = [];
  let zeroRows = 0;
  for (const { cells, number } of records) {
    try {
      if (cells.length !== headers.length) {
        throw new Error(`CSV row ${number} has the wrong number of columns`);
      }
      const values = columns.map((index) => cells[index].trim());
      const row = READERS[source](values, number);
      if (row) rows.push(row);
      else zeroRows++;
    } catch (error) {
      errors.push(`${(error as Error).message}.`);
    }
  }
  if (errors.length) throw new Error(errorSummary(errors));
  if (!rows.length) throw new Error('Every dividend in this file has a zero amount.');
  return { source, rows: holdsTax ? rows.map(withTaxTakenOff) : rows, zeroRows };
}

/** The first errors, then how many more rows need fixing. */
function errorSummary(errors: readonly string[]): string {
  const more = errors.length - MAX_ERRORS;
  if (more <= 0) return errors.join(' ');
  const rest = `${more} more ${more === 1 ? 'row needs' : 'rows need'} fixing.`;
  return [...errors.slice(0, MAX_ERRORS), rest].join(' ');
}

/**
 * Marks the rows already saved in the portfolio. Matches are counted, so two equal rows
 * against one saved dividend are one saved and one new: a stock can pay twice in a day.
 */
export function planDividendImport(
  rows: readonly DividendCsvRow[],
  entries: readonly Dividend[],
  portfolioId: string | null,
  choices: ImportChoices<number>,
): PlannedDividend[] {
  const unmatched = new Map<string, number>();
  for (const entry of entries) {
    if (entry.portfolio_id !== portfolioId) continue;
    const key = dividendKey(entry);
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
  }
  return rows.map((row, index) => {
    const key = dividendKey(row);
    const left = unmatched.get(key) ?? 0;
    const saved = left > 0;
    if (saved) unmatched.set(key, left - 1);
    return { ...row, index, saved, included: choices.get(index) ?? !saved };
  });
}

export function toDividendInputs(
  plan: readonly PlannedDividend[],
  portfolioId: string,
): DividendInput[] {
  return plan
    .filter((row) => row.included)
    .map((row) => ({
      portfolio_id: portfolioId,
      market: row.market,
      symbol: row.symbol,
      paid_on: row.paid_on,
      amount_inr: row.amount_inr,
      amount_usd: row.amount_usd,
      exchange_rate: row.exchange_rate,
      amount_usd_after_tax: row.amount_usd_after_tax,
      amount_inr_after_tax: row.amount_inr_after_tax,
    }));
}

function dividendKey(
  d: Pick<Dividend, 'market' | 'symbol' | 'paid_on' | 'amount_inr' | 'amount_usd'>,
): string {
  return JSON.stringify([d.market, d.symbol, d.paid_on, d.amount_inr, d.amount_usd]);
}

/** Shows what the file has, so a wrong file, a title row or another separator is easy to spot. */
function foundHeaders(cells: string[]): string {
  const names = cells.map((cell) => cell.trim().replace(/\s+/g, ' ')).filter(Boolean);
  if (!names.length) return 'This file is empty.';
  const shown = names
    .slice(0, MAX_FOUND_HEADERS)
    .map((name) =>
      name.length > MAX_HEADER_LENGTH ? `${name.slice(0, MAX_HEADER_LENGTH)}…` : name,
    );
  const more = names.length - shown.length;
  const rest = more ? ` and ${more} more` : '';
  return `Headers found in this file: ${shown.join(', ')}${rest}.`;
}

function detectLayout(headers: string[]): { source: DividendCsvSource; columns: number[] } | null {
  const layouts = [
    { source: 'template' as const, names: TEMPLATE_HEADERS },
    { source: 'zerodha' as const, names: ZERODHA_HEADERS },
    { source: 'indmoney' as const, names: INDMONEY_HEADERS },
    { source: 'indmoney' as const, names: INDMONEY_SHORT_HEADERS },
  ];
  for (const { source, names } of layouts) {
    const columns = findColumns(headers, names);
    if (columns) return { source, columns };
  }
  return null;
}

/** Reads one row, or returns null for a dividend too small to have an amount. */
const READERS: Record<DividendCsvSource, (values: string[], row: number) => DividendCsvRow | null> =
  { template: templateRow, zerodha: zerodhaRow, indmoney: indmoneyRow };

function templateRow(values: string[], row: number): DividendCsvRow {
  const [marketText, symbol, date, inr, usd] = values;
  const market = readMarket(marketText, row);
  if (market === 'IN' && usd) {
    throw new Error(`CSV row ${row} is for India, so leave Amount (USD) blank`);
  }
  return {
    market,
    symbol: readSymbol(symbol, row),
    paid_on: readDate(date, row, 'Date received'),
    amount_inr: readAmount(inr, row, 'Amount (INR)'),
    amount_usd: market === 'US' ? readAmount(usd, row, 'Amount (USD)') : null,
    ...NO_TAX_DETAILS,
  };
}

/** Quantity and dividend per share are not stored. */
function zerodhaRow(values: string[], row: number): DividendCsvRow {
  const [symbol, date, , , total] = values;
  return {
    market: 'IN',
    symbol: readSymbol(symbol.replace(ZERODHA_SYMBOL_MARK, ''), row),
    paid_on: readDate(date, row, 'Ex-date'),
    amount_inr: readAmount(total, row, 'Total dividend'),
    amount_usd: null,
    ...NO_TAX_DETAILS,
  };
}

/** The amounts before US tax are the dividend; the report's rounding can make either zero. */
function indmoneyRow(values: string[], row: number): DividendCsvRow | null {
  const [symbol, date, rate, usd, inr, usdAfterTax, inrAfterTax] = values;
  const read = {
    market: 'US' as const,
    symbol: readSymbol(symbol, row),
    paid_on: readDate(date, row, 'Date'),
    amount_inr: readRounded(inr, 2, row, 'INR Amount'),
    amount_usd: readRounded(usd, 2, row, 'USD Amount'),
    exchange_rate: rate ? readRounded(rate, 6, row, 'Exchange Rate') : null,
    amount_usd_after_tax: usdAfterTax
      ? readRounded(usdAfterTax, 2, row, 'USD Amount after Tax')
      : null,
    amount_inr_after_tax: inrAfterTax
      ? readRounded(inrAfterTax, 2, row, 'INR Amount after Tax')
      : null,
  };
  if (read.exchange_rate === 0) {
    throw new Error(`CSV row ${row} needs more than zero for Exchange Rate`);
  }
  if (
    (read.amount_usd_after_tax ?? 0) > read.amount_usd ||
    (read.amount_inr_after_tax ?? 0) > read.amount_inr
  ) {
    throw new Error(`CSV row ${row} has more after tax than before tax`);
  }
  return read.amount_usd && read.amount_inr ? read : null;
}

/** For a report whose after-tax columns hold the tax: what is left is the difference. */
function withTaxTakenOff(row: DividendCsvRow): DividendCsvRow {
  const left = (before: number | null, tax: number | null) =>
    before === null || tax === null ? null : Math.round((before - tax) * 100) / 100;
  return {
    ...row,
    amount_usd_after_tax: left(row.amount_usd, row.amount_usd_after_tax),
    amount_inr_after_tax: left(row.amount_inr, row.amount_inr_after_tax),
  };
}

function readMarket(text: string, row: number): DividendMarket {
  const market = text.toUpperCase();
  if (market === 'IN' || market === 'INDIA') return 'IN';
  if (market === 'US') return 'US';
  throw new Error(`CSV row ${row} needs IN or US for Market`);
}

function readSymbol(text: string, row: number): string {
  const symbol = normalizeSymbol(text);
  if (symbolError(symbol)) {
    throw new Error(`CSV row ${row} needs a Symbol of 1 to 20 characters`);
  }
  return symbol;
}

/** `YYYY-MM-DD`, or day first with dashes or slashes. */
function readDate(text: string, row: number, field: string): string {
  const iso = readCsvDate(text);
  if (!iso) {
    throw new Error(`CSV row ${row} needs ${field} as YYYY-MM-DD or DD-MM-YYYY`);
  }
  return iso;
}

/**
 * A calculated amount, which can have float noise (0.020000000000000001), rounded half up.
 * Rounds the digits as text, so no precision is lost on the way.
 */
function readRounded(text: string, scale: number, row: number, field: string): number {
  const match = /^[$₹]?\s*(\d{1,12}|\d{1,3}(?:,\d{2,3})+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`CSV row ${row} needs a valid non-negative number for ${field}`);
  const [, whole, fraction = ''] = match;
  const kept = fraction.slice(0, scale).padEnd(scale, '0');
  const roundUp = (fraction[scale] ?? '0') >= '5' ? 1 : 0;
  return (Number(whole.replaceAll(',', '') + kept) + roundUp) / 10 ** scale;
}

function readAmount(text: string, row: number, field: string): number {
  const amount = readNumber(text.replace(/^\$\s*/, ''), 2, row, field);
  if (amount === 0) throw new Error(`CSV row ${row} needs more than zero for ${field}`);
  return amount;
}
