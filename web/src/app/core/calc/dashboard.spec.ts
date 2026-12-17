import { employeeMoves, employeeChange, groupFor, rankMoves } from './dashboard';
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

it('uses held shares and current FX, excluding missing comparisons and pending shares', () => {
  const lot = {
    portfolio_id: 'A',
    security_id: 'x',
    current_price: 95,
    current_fx: 80,
    held_units: 2,
  };
  const rows = employeeMoves(
    [
      lot,
      { ...lot, portfolio_id: 'B' },
      { ...lot, current_fx: null },
      { ...lot, security_id: 'private' },
    ],
    [
      { ...lot, held_units: 1 },
      { ...lot, held_units: 0 },
    ],
    [{ id: 'x', market: 'US', symbol: 'SMPL' }],
    new Map([['US:SMPL', { price: 95, prevPrice: 100, date: '2026-01-01' }]]),
    '2026-01-02',
  );
  expect(employeeChange(rows, ['A'])).toBe(-1200);
  expect(employeeChange(rows, ['A', 'B'], 'RSU/ESOP')).toBe(-1600);
  expect(employeeChange(rows, ['B'], 'ESPP')).toBeUndefined();
  expect(rankMoves(rows, true).map((r) => r.value)).toEqual([-1600, -400]);
});
