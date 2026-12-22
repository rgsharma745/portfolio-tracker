import type { ForeignEntry } from '../../core/data/foreign-equity.service';
import {
  NO_LEDGER_FILTER,
  filterLedgerRows,
  ledgerSymbols,
  ledgerYears,
  sortLedgerRows,
} from './foreign-ledger-list';

function entry(id: string, fields: Partial<ForeignEntry>): ForeignEntry {
  return { id, portfolio_id: 'p1', entry_date: '2026-05-01', side: 'buy', amount: '0', ...fields };
}

const rows = [
  entry('a', { entry_date: '2026-05-10', symbol: 'SMPL', side: 'buy', amount: '100.5' }),
  entry('b', { entry_date: '2026-03-31', symbol: 'SNET', side: 'sell', amount: '20' }),
  entry('c', { entry_date: '2025-04-01', symbol: 'SMPL', side: 'sell', amount: '9.75' }),
  entry('d', { entry_date: '2026-05-10', symbol: 'SNET', side: 'buy', amount: '' }),
];
const ids = (list: ForeignEntry[]) => list.map((row) => row.id);

describe('foreign ledger list', () => {
  it('filters by financial year, side and ticker together', () => {
    expect(ids(filterLedgerRows(rows, NO_LEDGER_FILTER))).toEqual(['a', 'b', 'c', 'd']);
    // 31 Mar 2026 and 1 Apr 2025 are both in FY 2025–26.
    expect(ids(filterLedgerRows(rows, { ...NO_LEDGER_FILTER, fy: 2025 }))).toEqual(['b', 'c']);
    expect(ids(filterLedgerRows(rows, { fy: 2025, side: 'sell', symbol: 'SMPL' }))).toEqual(['c']);
    expect(ids(filterLedgerRows(rows, { ...NO_LEDGER_FILTER, side: 'buy' }))).toEqual(['a', 'd']);
  });

  it('sorts amounts as numbers with empty amounts last', () => {
    expect(ids(sortLedgerRows(rows, { key: 'amount', order: -1 }))).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(sortLedgerRows(rows, { key: 'amount', order: 1 }))).toEqual(['c', 'b', 'a', 'd']);
  });

  it('sorts dates and text, keeping the incoming order for ties', () => {
    expect(ids(sortLedgerRows(rows, { key: 'entry_date', order: -1 }))).toEqual([
      'a',
      'd',
      'b',
      'c',
    ]);
    expect(ids(sortLedgerRows(rows, { key: 'symbol', order: 1 }))).toEqual(['a', 'c', 'b', 'd']);
  });

  it('lists years newest first and tickers A to Z', () => {
    expect(ledgerYears(rows)).toEqual([2026, 2025]);
    expect(ledgerSymbols([...rows, entry('e', { symbol: null })])).toEqual(['SMPL', 'SNET']);
  });
});
