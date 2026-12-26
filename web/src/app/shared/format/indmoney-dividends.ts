import { dateToIso, isoToDate } from '../ui/date-input';

/** INDmoney's US dividend report, read by Dividends and by the US stocks wallet. Name is ignored. */
export const INDMONEY_HEADERS = [
  'Symbol',
  'Date',
  'Exchange Rate',
  'USD Amount',
  'INR Amount',
  'USD Amount after Tax',
  'INR Amount after Tax',
] as const;
/** The same columns under shorter names. */
export const INDMONEY_SHORT_HEADERS = [
  'Symbol',
  'Date',
  'Exchange Rate',
  'US',
  'INR',
  'US after Tax',
  'INR after Tax',
] as const;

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
  return iso && dateToIso(isoToDate(iso)) === iso ? iso : null;
}
