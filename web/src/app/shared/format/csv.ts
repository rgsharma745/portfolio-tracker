import { daysInMonth, parseIsoDate } from '../../core/calc/common';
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

/**
 * A calculated amount, which can have float noise (0.020000000000000001), rounded half up.
 * Rounds the digits as text, so no precision is lost on the way.
 */
export function readRounded(text: string, scale: number, row: number, field: string): number {
  const match = /^[$₹]?\s*(\d{1,12}|\d{1,3}(?:,\d{2,3})+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`CSV row ${row} needs a valid non-negative number for ${field}`);
  const [, whole, fraction = ''] = match;
  const kept = fraction.slice(0, scale).padEnd(scale, '0');
  const roundUp = (fraction[scale] ?? '0') >= '5' ? 1 : 0;
  return (Number(whole.replaceAll(',', '') + kept) + roundUp) / 10 ** scale;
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

/** Ignores case, spaces and punctuation: "Ex-date", "Ex Date" and "ex_date" are the same. */
export function headerKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Where each named column is, or null unless every one appears exactly once. */
export function findColumns(headers: readonly string[], names: readonly string[]): number[] | null {
  const found = headers.map(headerKey);
  const keys = names.map(headerKey);
  const columns = keys.map((key) => found.indexOf(key));
  const once = keys.every((key, i) => columns[i] === found.lastIndexOf(key));
  return !columns.includes(-1) && once ? columns : null;
}

/** `YYYY-MM-DD` from that format, or from day first with dashes or slashes; null if invalid. */
export function readCsvDate(text: string): string | null {
  const dayFirst = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(text);
  const iso = dayFirst
    ? `${dayFirst[4]}-${dayFirst[3].padStart(2, '0')}-${dayFirst[1].padStart(2, '0')}`
    : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const { year, month, day } = parseIsoDate(iso);
  const valid = month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
  return valid ? iso : null;
}

const MAX_ERRORS = 5;
const MAX_FOUND_HEADERS = 10;
const MAX_HEADER_LENGTH = 60;

/** The first errors, then how many more rows need fixing. */
export function csvErrorSummary(errors: readonly string[]): string {
  const more = errors.length - MAX_ERRORS;
  if (more <= 0) return errors.join(' ');
  const rest = `${more} more ${more === 1 ? 'row needs' : 'rows need'} fixing.`;
  return [...errors.slice(0, MAX_ERRORS), rest].join(' ');
}

/** Shows what the file has, so a wrong file, a title row or another separator is easy to spot. */
export function foundHeaders(cells: readonly string[]): string {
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
