import { dailyHistory } from './history';

it('combines scoped savings by date including zero and overdrawn days within the range', () => {
  const day = (portfolio_id: string, snap_date: string, savings: number) => ({
    portfolio_id,
    snap_date,
    savings,
  });
  const rows = [
    day('a', '2026-11-03', 100),
    day('b', '2026-11-03', 50.25),
    day('a', '2026-11-01', -50),
    day('b', '2026-11-02', 0),
    day('other', '2026-11-01', 800),
    day('a', '2026-09-01', 1000),
  ];
  expect(dailyHistory(rows, ['a', 'b'], '1M', '2026-11-03', (s) => s.savings)).toEqual([
    { date: '2026-11-01', value: -50 },
    { date: '2026-11-02', value: 0 },
    { date: '2026-11-03', value: 150.25 },
  ]);
});
