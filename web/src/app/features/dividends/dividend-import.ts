import type { DividendMarket } from '../../core/calc/dividends';
import type { Dividend, DividendInput } from '../../core/data/dividends.service';
import { CsvColumn, csvRecords, readNumber } from '../../shared/format/csv';
import type { ImportChoices } from '../../shared/ui/import-check';
import { dateToIso, isoToDate } from '../../shared/ui/date-input';
import { normalizeSymbol, symbolError } from './dividend-form';

/** The app's own template, or the dividend report from Zerodha Console. */
export type DividendCsvSource = 'template' | 'zerodha';

export interface DividendCsvRow {
  market: DividendMarket;
  symbol: string;
  /** `YYYY-MM-DD`. */
  paid_on: string;
  amount_inr: number;
  amount_usd: number | null;
}

export interface DividendCsv {
  source: DividendCsvSource;
  rows: DividendCsvRow[];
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
  const headers = header?.cells.map(headerKey) ?? [];
  const layout = detectLayout(headers);
  if (!layout) {
    throw new Error(
      `${foundHeaders(header?.cells ?? [])} Use one column each for ${TEMPLATE_HEADERS.join(', ')}, or Zerodha's ${ZERODHA_HEADERS.join(', ')}.`,
    );
  }
  const { source, columns } = layout;
  if (!records.length) throw new Error('The CSV contains no dividends.');
  const rows: DividendCsvRow[] = [];
  const errors: string[] = [];
  for (const { cells, number } of records) {
    try {
      if (cells.length !== headers.length) {
        throw new Error(`CSV row ${number} has the wrong number of columns`);
      }
      const values = columns.map((index) => cells[index].trim());
      rows.push(source === 'zerodha' ? zerodhaRow(values, number) : templateRow(values, number));
    } catch (error) {
      errors.push(`${(error as Error).message}.`);
    }
  }
  if (errors.length > MAX_ERRORS) {
    const more = errors.length - MAX_ERRORS;
    errors.splice(
      MAX_ERRORS,
      more,
      `${more} more ${more === 1 ? 'row needs' : 'rows need'} fixing.`,
    );
  }
  if (errors.length) throw new Error(errors.join(' '));
  return { source, rows };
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
    .map(({ market, symbol, paid_on, amount_inr, amount_usd }) => ({
      portfolio_id: portfolioId,
      market,
      symbol,
      paid_on,
      amount_inr,
      amount_usd,
    }));
}

function dividendKey(
  d: Pick<Dividend, 'market' | 'symbol' | 'paid_on' | 'amount_inr' | 'amount_usd'>,
): string {
  return JSON.stringify([d.market, d.symbol, d.paid_on, d.amount_inr, d.amount_usd]);
}

/** Ignores case, spaces and punctuation: "Ex-date", "Ex Date" and "ex_date" are the same. */
function headerKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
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
  return `Headers found in this file: ${shown.join(', ')}${more ? ` and ${more} more` : ''}.`;
}

function detectLayout(headers: string[]): { source: DividendCsvSource; columns: number[] } | null {
  const layouts = [
    { source: 'template' as const, names: TEMPLATE_HEADERS },
    { source: 'zerodha' as const, names: ZERODHA_HEADERS },
  ];
  for (const { source, names } of layouts) {
    const keys = names.map(headerKey);
    const columns = keys.map((key) => headers.indexOf(key));
    const once = keys.every((key, i) => columns[i] === headers.lastIndexOf(key));
    if (!columns.includes(-1) && once) return { source, columns };
  }
  return null;
}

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
  const dayFirst = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(text);
  const iso = dayFirst
    ? `${dayFirst[4]}-${dayFirst[3].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`
    : text;
  if (!iso || dateToIso(isoToDate(iso)) !== iso) {
    throw new Error(`CSV row ${row} needs ${field} as YYYY-MM-DD or DD-MM-YYYY`);
  }
  return iso;
}

function readAmount(text: string, row: number, field: string): number {
  const amount = readNumber(text.replace(/^\$\s*/, ''), 2, row, field);
  if (amount === 0) throw new Error(`CSV row ${row} needs more than zero for ${field}`);
  return amount;
}
