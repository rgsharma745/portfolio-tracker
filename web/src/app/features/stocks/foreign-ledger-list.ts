import { fyStart } from '../../core/calc/common';
import type { ForeignEntry } from '../../core/data/foreign-equity.service';
import { Sort, sortRows } from '../../shared/format/sort';

/** The Filter sheet's choices for a US wallet, dividend or trade list. '' or 'all' means any. */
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

export function filterLedgerRows(
  rows: readonly ForeignEntry[],
  filter: LedgerFilter,
): ForeignEntry[] {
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
export function sortLedgerRows(rows: readonly ForeignEntry[], sort: Sort): ForeignEntry[] {
  if (TEXT_KEYS.has(sort.key)) return sortRows(rows, sort);
  const numeric = rows.map((row) => {
    const raw = (row as unknown as Record<string, unknown>)[sort.key];
    const value = raw === null || raw === undefined || raw === '' ? null : Number(raw);
    return { row, value: Number.isFinite(value) ? value : null };
  });
  return sortRows(numeric, { key: 'value', order: sort.order }).map(({ row }) => row);
}

/** Financial years with entries, newest first. */
export function ledgerYears(rows: readonly ForeignEntry[]): number[] {
  return [...new Set(rows.map((row) => fyStart(row.entry_date)))].sort((a, b) => b - a);
}

/** Tickers with entries, A to Z. */
export function ledgerSymbols(rows: readonly ForeignEntry[]): string[] {
  return [...new Set(rows.flatMap((row) => (row.symbol ? [row.symbol] : [])))].sort((a, b) =>
    a.localeCompare(b),
  );
}
