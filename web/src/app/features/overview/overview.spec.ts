import { EMPTY_TOTALS } from '../../core/calc/common';
import {
  allocation,
  historySeries,
  withInvested,
  withNpsInvested,
  summaryRow,
  totalRow,
} from './overview-calc';

const totals = (value: number, invested: number, dayChange: number, count: number) => ({
  ...EMPTY_TOTALS,
  value,
  invested,
  pl: value - invested,
  dayChange,
  count,
});

describe('summary rows', () => {
  it('combines MF and stocks per portfolio and adds a family total', () => {
    const me = summaryRow('me', 'Me', totals(1500, 1000, 10, 2), totals(500, 600, -5, 1));
    const wife = summaryRow('wife', 'Wife', totals(1000, 1000, 0, 1), EMPTY_TOTALS);
    expect(me).toMatchObject({ holdings: 3, invested: 1600, value: 2000, pl: 400, dayChange: 5 });
    expect(me.plPercent).toBe(25);
    expect(totalRow([me, wife])).toMatchObject({
      name: 'Family total',
      holdings: 4,
      invested: 2600,
      value: 3000,
      pl: 400,
      dayChange: 5,
    });
    expect(totalRow([])).toMatchObject({ value: 0, plPercent: 0 });
  });
});

describe('allocation', () => {
  it('gives each positive part its share', () => {
    expect(
      allocation([
        { key: 'mf', label: 'MF', value: 300 },
        { key: 'stocks', label: 'Stocks', value: 100 },
        { key: 'equity', label: 'Employee equity', value: 0 },
        { key: 'savings', label: 'Savings', value: -5 },
      ]),
    ).toEqual([
      { key: 'mf', label: 'MF', value: 300, share: 75 },
      { key: 'stocks', label: 'Stocks', value: 100, share: 25 },
    ]);
    expect(allocation([])).toEqual([]);
  });
});

describe('historySeries', () => {
  const snap = (
    portfolio_id: string,
    snap_date: string,
    mf_value: number,
    india_stocks_value = 0,
  ) => ({
    portfolio_id,
    snap_date,
    mf_value,
    india_stocks_value,
  });
  const snapshots = [
    snap('me', '2026-11-03', 100, 50),
    snap('wife', '2026-11-03', 20),
    snap('me', '2026-09-01', 90),
    snap('me', '2025-01-01', 10),
    snap('old', '2026-11-03', 999),
  ];

  it('sums only mutual fund values across portfolios per day, oldest first', () => {
    expect(historySeries(snapshots, ['me', 'wife'], 'All', '2026-11-04')).toEqual([
      { date: '2025-01-01', value: 10 },
      { date: '2026-09-01', value: 90 },
      { date: '2026-11-03', value: 120 },
    ]);
  });

  it('plots stock values separately, including dates with zero value', () => {
    expect(historySeries(snapshots, ['me', 'wife'], '6M', '2026-11-04', 'stocks')).toEqual([
      { date: '2026-09-01', value: 0 },
      { date: '2026-11-03', value: 50 },
    ]);
  });

  it('plots Indian stocks on every day, and US stocks only on days recorded separately', () => {
    const split = (id: string, date: string, india: number, us?: number | null) => ({
      ...snap(id, date, 0, india),
      us_stocks_value: us,
    });
    const rows = [
      split('me', '2026-10-30', 100), // before the column existed
      split('me', '2026-10-31', 100, null),
      split('me', '2026-11-01', 60, 40), // Wife's split is missing on this day
      split('wife', '2026-11-01', 20, null),
      split('me', '2026-11-02', 65, 45),
      split('wife', '2026-11-02', 20, 0),
      split('me', '2026-11-03', 120, 0),
      split('old', '2026-11-03', 999, null), // out of scope
    ];
    const plot = (ids: string[], series: 'indiaStocks' | 'usStocks') =>
      historySeries(rows, ids, 'All', '2026-11-04', series);
    expect(plot(['me', 'wife'], 'indiaStocks')).toEqual([
      { date: '2026-10-30', value: 100 },
      { date: '2026-10-31', value: 100 },
      { date: '2026-11-01', value: 80 },
      { date: '2026-11-02', value: 85 },
      { date: '2026-11-03', value: 120 },
    ]);
    expect(plot(['me', 'wife'], 'usStocks')).toEqual([
      { date: '2026-11-02', value: 45 },
      { date: '2026-11-03', value: 0 },
    ]);
    expect(plot(['me'], 'usStocks')).toHaveLength(3);
    // All Stocks and Net worth count both markets on every day, split or not.
    const both = [100, 100, 100, 110, 120];
    for (const series of ['stocks', 'netWorth'] as const) {
      const points = historySeries(rows, ['me'], 'All', '2026-11-04', series);
      expect(points.map((p) => p.value)).toEqual(both);
    }
  });

  it('plots RSU/ESOP, ESPP holdings and the ESPP wallet separately', () => {
    const rows = [
      {
        ...snap('me', '2026-11-03', 0),
        rsu_esop_value: 500,
        espp_value: 300,
        espp_wallet_value: 100,
        espp_pending_value: 50,
      },
    ];
    expect(historySeries(rows, ['me'], 'All', '2026-11-04', 'equity')).toEqual([
      { date: '2026-11-03', value: 500 },
    ]);
    expect(historySeries(rows, ['me'], 'All', '2026-11-04', 'espp')).toEqual([
      { date: '2026-11-03', value: 350 },
    ]);
    expect(historySeries(rows, ['me'], 'All', '2026-11-04', 'esppWallet')).toEqual([
      { date: '2026-11-03', value: 100 },
    ]);
  });

  it('limits to the range', () => {
    expect(historySeries(snapshots, ['me'], '1M', '2026-11-04')).toEqual([
      { date: '2026-11-03', value: 100 },
    ]);
    expect(historySeries(snapshots, ['me'], '6M', '2026-11-04')).toHaveLength(2);
    expect(historySeries(snapshots, ['me'], '1Y', '2026-11-04')).toHaveLength(2);
  });

  it('plots the PF balance from the first day it is above zero', () => {
    const pf = (portfolio_id: string, snap_date: string, pf_balance: number) => ({
      ...snap(portfolio_id, snap_date, 1),
      pf_balance,
    });
    const rows = [
      pf('me', '2026-09-01', 0),
      pf('me', '2026-10-01', 500),
      pf('wife', '2026-10-01', 100),
      pf('me', '2026-11-01', 700),
      snap('wife', '2026-11-01', 1), // a row without the column counts as 0
    ];
    expect(historySeries(rows, ['me', 'wife'], 'All', '2026-11-04', 'pf')).toEqual([
      { date: '2026-10-01', value: 600 },
      { date: '2026-11-01', value: 700 },
    ]);
    expect(historySeries([pf('me', '2026-11-01', 0)], ['me'], 'All', '2026-11-04', 'pf')).toEqual(
      [],
    );
  });

  it('plots the PPF balance from the first day it is above zero', () => {
    const rows = [
      { ...snap('me', '2026-09-01', 1), ppf_balance: 0 },
      { ...snap('me', '2026-10-01', 1), ppf_balance: 150000 },
      { ...snap('wife', '2026-10-01', 1), ppf_balance: 500 },
      snap('me', '2026-11-01', 1), // a row without the column counts as 0
    ];
    expect(historySeries(rows, ['me', 'wife'], 'All', '2026-11-04', 'ppf')).toEqual([
      { date: '2026-10-01', value: 150500 },
      { date: '2026-11-01', value: 0 },
    ]);
  });

  it('plots the NPS value from the first day it is above zero', () => {
    const rows = [
      { ...snap('me', '2026-09-01', 1), nps_value: 0 },
      { ...snap('me', '2026-10-01', 1), nps_value: 388900.5 },
      { ...snap('wife', '2026-10-01', 1), nps_value: 33116.94 },
    ];
    expect(historySeries(rows, ['me', 'wife'], 'All', '2026-11-04', 'nps')).toEqual([
      { date: '2026-10-01', value: 422017.44 },
    ]);
  });
});
it('includes cash, pending purchases and signed debt even for negative net worth', () => {
  const sample = {
    snap_date: '2026-07-04',
    portfolio_id: 'a',
    mf_value: 10,
    india_stocks_value: 10,
    espp_pending_value: 5,
    foreign_wallet_value: -10,
    savings: 5,
    card_dues: 30,
  };
  expect(
    historySeries(
      [sample, { ...sample, snap_date: '2025-01-01' }],
      ['a'],
      '3M',
      '2026-07-05',
      'netWorth',
    ),
  ).toEqual([{ date: sample.snap_date, value: -10 }]);
});

it('adds the invested cost only where every selected portfolio recorded one', () => {
  const row = (portfolio_id: string, snap_date: string, mf_invested?: number | null) => ({
    portfolio_id,
    snap_date,
    mf_invested,
  });
  const rows = [
    row('me', '2026-11-01'), // before the column existed
    row('me', '2026-11-02', 80),
    row('wife', '2026-11-02', null),
    row('wife', '2026-11-03', 0),
    row('me', '2026-11-03', 80),
    row('old', '2026-11-03', null), // out of scope
  ];
  const points = ['2026-11-01', '2026-11-02', '2026-11-03'].map((date) => ({ date, value: 100 }));
  const invested = (ids: string[]) => withInvested(points, rows, ids, 'mf').map((p) => p.invested);
  expect(invested(['me', 'wife'])).toEqual([null, null, 80]);
  expect(invested(['me'])).toEqual([null, 80, 80]);
  expect(withInvested(points, rows, ['me'], 'netWorth')).toEqual(points);
});

it('adds the NPS contributions made up to each day', () => {
  const row = (portfolio_id: string, snap_date: string, nps_value: number) => ({
    portfolio_id,
    snap_date,
    nps_value,
  });
  const rows = [
    row('me', '2026-11-01', 50), // valued before its first contribution
    row('me', '2026-11-02', 110),
    row('me', '2026-11-03', 170),
    row('wife', '2026-11-02', 0), // contributed, but not valued yet
    row('wife', '2026-11-03', 40),
    row('old', '2026-11-03', 10), // out of scope
  ];
  const paid = (portfolio_id: string, contribution_date: string, amount: number) => ({
    portfolio_id,
    contribution_date,
    amount,
  });
  const contributions = [
    paid('me', '2026-11-03', 60),
    paid('me', '2026-11-02', 100),
    paid('wife', '2026-11-01', 30),
    paid('me', '2026-11-04', 999), // after the last day
  ];
  const points = ['2026-11-01', '2026-11-02', '2026-11-03'].map((date) => ({ date, value: 1 }));
  const invested = (ids: string[], from = contributions) =>
    withNpsInvested(points, rows, from, ids).map((p) => p.invested);
  expect(invested(['me'])).toEqual([null, 100, 160]);
  expect(invested(['me', 'wife'])).toEqual([null, 100, 190]);
  // A partial cost never sits beside a full value.
  expect(invested(['me', 'wife', 'old'])).toEqual([null, 100, null]);
  expect(invested(['me'], [])).toEqual([null, null, null]);
});
