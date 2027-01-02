import { fyStart } from '../../core/calc/common';
import { Sort, sortRows } from '../../shared/format/sort';

/** What a list of dated entries needs to be filtered: US ledger entries and Indian trades. */
export interface LedgerListRow {
  entry_date: string;
  side: string;
  symbol?: string | null;
}

/** The Filter sheet's choices for a wallet, dividend or trade list. '' or 'all' means any. */
export interface LedgerFilter {
  /** A financial year's start (April), or every year. */
  fy: number | 'all';
  /** deposit, withdrawal, buy or sell. */
  side: string;
  symbol: string;
}

export const NO_LEDGER_FILTER: LedgerFilter = { fy: 'all', side: '', symbol: '' };

/** Text columns; the ledger keeps every other amount as numeric text. */
const TEXT_KEYS = new Set(['entry_date', 'side', 'symbol', 'name', 'portfolio_id']);

export function filterLedgerRows<T extends LedgerListRow>(
  rows: readonly T[],
  filter: LedgerFilter,
): T[] {
  return rows.filter(
    (row) =>
      (filter.fy === 'all' || fyStart(row.entry_date) === filter.fy) &&
      (!filter.side || row.side === filter.side) &&
      (!filter.symbol || row.symbol === filter.symbol),
  );
}

/**
 * Sorts by one column: amounts numerically, dates and text alphabetically, empty values last.
 * Rows that tie keep the order they came in (newest first, then the broker's sequence).
 */
export function sortLedgerRows<T extends LedgerListRow>(rows: readonly T[], sort: Sort): T[] {
  if (TEXT_KEYS.has(sort.key)) return sortRows(rows, sort);
  const numeric = rows.map((row) => {
    const raw = (row as unknown as Record<string, unknown>)[sort.key];
    const value = raw === null || raw === undefined || raw === '' ? null : Number(raw);
    return { row, value: Number.isFinite(value) ? value : null };
  });
  return sortRows(numeric, { key: 'value', order: sort.order }).map(({ row }) => row);
}

/** Financial years with entries, newest first. */
export function ledgerYears(rows: readonly LedgerListRow[]): number[] {
  return [...new Set(rows.map((row) => fyStart(row.entry_date)))].sort((a, b) => b - a);
}

/** Tickers with entries, A to Z. */
export function ledgerSymbols(rows: readonly LedgerListRow[]): string[] {
  return [...new Set(rows.flatMap((row) => (row.symbol ? [row.symbol] : [])))].sort((a, b) =>
    a.localeCompare(b),
  );
}
