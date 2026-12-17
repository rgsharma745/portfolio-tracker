import { Totals, daysBetween, plPercent } from '../../core/calc/common';

/** One row of the Overview summary table: MF, stocks and employee equity (INR) for one portfolio. */
export interface PortfolioSummaryRow {
  id: string;
  name: string;
  holdings: number;
  invested: number;
  value: number;
  pl: number;
  plPercent: number;
  dayChange: number;
}

const EMPTY_EQUITY: {
  count: number;
  basis: number;
  value: number;
  dayChange?: number;
  comparableValue?: number;
} = {
  count: 0,
  basis: 0,
  value: 0,
};

/** Combines investment totals in INR into one summary row. */
export function summaryRow(
  id: string,
  name: string,
  mf: Totals,
  stocks: Totals,
  equity: {
    count: number;
    basis: number;
    value: number;
    dayChange?: number;
    comparableValue?: number;
  } = EMPTY_EQUITY,
): PortfolioSummaryRow {
  const invested = mf.invested + stocks.invested + equity.basis;
  const value = mf.value + stocks.value + equity.value;
  const pl = mf.value + stocks.value + (equity.comparableValue ?? equity.value) - invested;
  return {
    id,
    name,
    holdings: mf.count + stocks.count + equity.count,
    invested,
    value,
    pl,
    plPercent: plPercent(pl, invested),
    dayChange: mf.dayChange + stocks.dayChange + (equity.dayChange ?? 0),
  };
}

/** The family total row: the sum of the portfolio rows. */
export function totalRow(rows: readonly PortfolioSummaryRow[]): PortfolioSummaryRow {
  const sum = (key: 'holdings' | 'invested' | 'value' | 'pl' | 'dayChange') =>
    rows.reduce((total, r) => total + r[key], 0);
  const invested = sum('invested');
  const value = sum('value');
  return {
    id: 'total',
    name: 'Family total',
    holdings: sum('holdings'),
    invested,
    value,
    pl: sum('pl'),
    plPercent: plPercent(sum('pl'), invested),
    dayChange: sum('dayChange'),
  };
}

export interface AllocationPart {
  key: string;
  label: string;
  value: number;
  /** 0 to 100. */
  share: number;
}

/** Splits a whole into its positive parts with their shares (zero or negative parts drop). */
export function allocation(
  parts: readonly { key: string; label: string; value: number }[],
): AllocationPart[] {
  const positive = parts.filter((p) => p.value > 0);
  const total = positive.reduce((sum, p) => sum + p.value, 0);
  return positive.map((p) => ({ ...p, share: total ? (p.value / total) * 100 : 0 }));
}

export type HistoryRange = '1M' | '3M' | '6M' | '1Y' | 'All';

export const HISTORY_RANGE_DAYS: Record<HistoryRange, number | null> = {
  '1M': 31,
  '3M': 92,
  '6M': 183,
  '1Y': 366,
  All: null,
};

export interface HistoryPoint {
  date: string;
  value: number;
}

/** The balance series available in the Overview history chart. */
export type HistorySeries =
  | 'netWorth'
  | 'mf'
  | 'stocks'
  | 'equity'
  | 'pf'
  | 'ppf'
  | 'nps'
  | 'fd'
  | 'espp'
  | 'esppWallet'
  | 'foreignWallet';

function seriesValue(
  s: {
    savings?: number;
    card_dues?: number;
    mf_value: number;
    stocks_value: number;
    rsu_esop_value?: number;
    espp_value?: number;
    espp_wallet_value?: number;
    foreign_wallet_value?: number;
    espp_pending_value?: number;
    pf_balance?: number;
    ppf_balance?: number;
    nps_value?: number;
    fd_value?: number;
  },
  series: HistorySeries,
): number {
  switch (series) {
    case 'netWorth':
      return (
        s.mf_value +
        s.stocks_value +
        (s.savings ?? 0) +
        (s.pf_balance ?? 0) +
        (s.ppf_balance ?? 0) +
        (s.fd_value ?? 0) +
        (s.nps_value ?? 0) +
        (s.rsu_esop_value ?? 0) +
        (s.espp_value ?? 0) +
        (s.espp_pending_value ?? 0) +
        (s.espp_wallet_value ?? 0) +
        (s.foreign_wallet_value ?? 0) -
        (s.card_dues ?? 0)
      );
    case 'pf':
      return s.pf_balance ?? 0;
    case 'ppf':
      return s.ppf_balance ?? 0;
    case 'nps':
      return s.nps_value ?? 0;
    case 'fd':
      return s.fd_value ?? 0;
    case 'mf':
      return s.mf_value;
    case 'stocks':
      return s.stocks_value;
    case 'equity':
      return s.rsu_esop_value ?? 0;
    case 'espp':
      return (s.espp_value ?? 0) + (s.espp_pending_value ?? 0);
    case 'foreignWallet':
      return s.foreign_wallet_value ?? 0;
    case 'esppWallet':
      return s.espp_wallet_value ?? 0;
  }
}

/**
 * Values summed across the selected portfolios per day, oldest first and limited to the range.
 * PF, PPF, NPS and FD start on their first positive day.
 */
export function historySeries(
  snapshots: readonly {
    portfolio_id: string;
    snap_date: string;
    savings?: number;
    card_dues?: number;
    mf_value: number;
    stocks_value: number;
    rsu_esop_value?: number;
    espp_value?: number;
    espp_wallet_value?: number;
    foreign_wallet_value?: number;
    espp_pending_value?: number;
    pf_balance?: number;
    ppf_balance?: number;
    nps_value?: number;
    fd_value?: number;
  }[],
  portfolioIds: readonly string[],
  range: HistoryRange,
  today: string,
  series: HistorySeries = 'mf',
): HistoryPoint[] {
  const ids = new Set(portfolioIds);
  const days = HISTORY_RANGE_DAYS[range];
  const byDate = new Map<string, number>();
  for (const s of snapshots) {
    if (!ids.has(s.portfolio_id)) continue;
    if (days !== null && daysBetween(s.snap_date, today) > days) continue;
    const value = seriesValue(s, series);
    byDate.set(s.snap_date, (byDate.get(s.snap_date) ?? 0) + value);
  }
  const points = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
  if (series === 'netWorth' || series === 'mf' || series === 'stocks') return points;
  const first = points.findIndex((p) => (series === 'foreignWallet' ? p.value !== 0 : p.value > 0));
  return first === -1 ? [] : points.slice(first);
}
