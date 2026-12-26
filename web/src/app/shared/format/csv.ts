import { parseDecimal } from './number';

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
}

/**
 * Builds RFC 4180 CSV (CRLF line endings). Numbers are written raw (no grouping or
 * rounding) so spreadsheets can sum them. Cells that a spreadsheet would run as a
 * formula are prefixed with an apostrophe: a formula character, even after leading
 * whitespace or line breaks, or a cell that starts with a tab or line break.
 */
export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[]): string {
  const lines = [
    columns.map((c) => escape(c.header)),
    ...rows.map((row) => columns.map((c) => escape(c.value(row)))),
  ];
  return lines.map((cells) => cells.join(',')).join('\r\n') + '\r\n';
}

const FORMULA = /^(?:\s*[=+\-@]|[\t\r\n])/;

function escape(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Plain digits, thousands (1,234,567) or lakhs (12,34,567), each with optional decimals. */
const NUMBER_FORMATS = [
  /^\d+(?:\.\d+)?$/,
  /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/,
  /^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d+)?$/,
];

/** A non-negative amount from a CSV cell, refusing anything that would lose precision. */
export function readNumber(text: string, scale: number, row: number, field: string): number {
  const value = text.replace(/^₹\s*/, '');
  const number = parseDecimal(value);
  const [integer, decimals = ''] = value.replaceAll(',', '').split('.');
  const whole = integer.replace(/^0+(?=\d)/, '');
  let fractionEnd = decimals.length;
  while (fractionEnd > 0 && decimals[fractionEnd - 1] === '0') fractionEnd--;
  const fraction = decimals.slice(0, fractionEnd);
  const normalized = fraction ? whole + '.' + fraction : whole;
  if (
    !NUMBER_FORMATS.some((format) => format.test(value)) ||
    number === null ||
    !Number.isFinite(number) ||
    whole.length > 18 - scale ||
    fraction.length > scale ||
    String(number) !== normalized
  ) {
    throw new Error(`CSV row ${row} needs a valid non-negative number for ${field}`);
  }
  return number;
}

/** Splits CSV text into records, numbered from 1 with blank rows counted but left out. */
export function csvRecords(text: string): { cells: string[]; number: number }[] {
  const records: { cells: string[]; number: number }[] = [];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\r|\n|$)/y;
  let cells: string[] = [];
  let number = 1;
  while (field.lastIndex < text.length || cells.length) {
    const match = field.exec(text);
    if (!match) throw new Error(`CSV row ${number} has invalid quoting.`);
    const [, quoted, plain, delimiter] = match;
    cells.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (delimiter === ',') continue;
    if (cells.some((cell) => cell.trim())) records.push({ cells, number });
    cells = [];
    number++;
  }
  return records;
}
