import { groupFor, rankMoves } from './dashboard';
import { describe, it, expect } from 'vitest';
describe('dashboard', () => {
  it('groups balances by purpose', () => {
    expect(['PF', 'ESPP', 'Indian Stocks', 'Savings'].map(groupFor)).toEqual([
      'Retirement',
      'Employee equity',
      'Funds & stocks',
      'Cash & deposits',
    ]);
  });
  it('combines folios and ranks losses by magnitude', () => {
    const row = {
      key: 'x',
      label: 'Example',
      type: 'Mutual Funds',
      dayChange: 5,
      priceDate: '2026-01-01',
      stale: false,
    };
    const rows = [row, row, { ...row, key: 'y', dayChange: -12 }, { ...row, dayChange: null }];
    expect(rankMoves(rows, true).map((m) => m.value)).toEqual([-12, 10]);
    expect(rankMoves(rows, false).map((m) => m.value)).toEqual([-2, 0, 0, 0]);
  });
});
