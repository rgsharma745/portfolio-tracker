import { Totals, plPercent } from '../../core/calc/common';
import { dailyHistory, HistoryPoint, HistoryRange } from '../../core/calc/history';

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

/** The balance series available in the Overview history chart. */
export type HistorySeries =
  | 'netWorth'
  | 'mf'
  | 'stocks'
  | 'indiaStocks'
  | 'usStocks'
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
    india_stocks_value: number;
    us_stocks_value?: number | null;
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
        s.india_stocks_value +
        (s.us_stocks_value ?? 0) +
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
      return s.india_stocks_value + (s.us_stocks_value ?? 0);
    case 'indiaStocks':
      return s.india_stocks_value;
    case 'usStocks':
      return s.us_stocks_value ?? 0;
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
 * PF, PPF, NPS and FD start on their first positive day. US stocks skip a day when any selected
 * portfolio has no US value for it. Indian stocks keep those days, which hold both markets.
 */
export function historySeries(
  snapshots: readonly {
    portfolio_id: string;
    snap_date: string;
    savings?: number;
    card_dues?: number;
    mf_value: number;
    india_stocks_value: number;
    us_stocks_value?: number | null;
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
  const points = dailyHistory(snapshots, portfolioIds, range, today, (s) => seriesValue(s, series));
  if (series === 'indiaStocks') return points;
  if (series === 'usStocks') {
    const unsplit = new Set(
      snapshots
        .filter((s) => portfolioIds.includes(s.portfolio_id) && s.us_stocks_value == null)
        .map((s) => s.snap_date),
    );
    return points.filter((p) => !unsplit.has(p.date));
  }
  if (series === 'netWorth' || series === 'mf' || series === 'stocks') return points;
  const first = points.findIndex((p) => (series === 'foreignWallet' ? p.value !== 0 : p.value > 0));
  return first === -1 ? [] : points.slice(first);
}

const INVESTED_COLUMN = {
  mf: 'mf_invested',
  indiaStocks: 'india_stocks_invested',
  usStocks: 'us_stocks_invested',
  espp: 'espp_invested',
} as const;

type InvestedColumn = (typeof INVESTED_COLUMN)[keyof typeof INVESTED_COLUMN];

/**
 * Adds the invested cost to the points of a series that records one. It is null on days when any
 * selected portfolio has no recorded cost, so a partial cost never sits beside a full value.
 */
export function withInvested(
  points: readonly HistoryPoint[],
  snapshots: readonly ({ portfolio_id: string; snap_date: string } & Partial<
    Record<InvestedColumn, number | null>
  >)[],
  portfolioIds: readonly string[],
  series: HistorySeries,
): (HistoryPoint & { invested?: number | null })[] {
  if (!(series in INVESTED_COLUMN)) return [...points];
  const column = INVESTED_COLUMN[series as keyof typeof INVESTED_COLUMN];
  const byDate = new Map<string, number | null>();
  for (const s of snapshots) {
    if (!portfolioIds.includes(s.portfolio_id)) continue;
    const sum = byDate.get(s.snap_date);
    const cost = s[column] ?? null;
    byDate.set(s.snap_date, sum === null || cost === null ? null : (sum ?? 0) + cost);
  }
  return points.map((p) => ({ ...p, invested: byDate.get(p.date) ?? null }));
}

/**
 * Adds the NPS contributions made up to each day. They are dated, so every past day has a cost
 * without storing one in the snapshot. A portfolio with no NPS value that day adds no cost, and a
 * day is null when a portfolio has a value but no contribution yet.
 */
export function withNpsInvested(
  points: readonly HistoryPoint[],
  snapshots: readonly { portfolio_id: string; snap_date: string; nps_value?: number }[],
  contributions: readonly { portfolio_id: string; contribution_date: string; amount: number }[],
  portfolioIds: readonly string[],
): (HistoryPoint & { invested: number | null })[] {
  const byDate = new Map<string, number | null>();
  for (const s of snapshots) {
    if (!portfolioIds.includes(s.portfolio_id) || !s.nps_value) continue;
    const sum = byDate.get(s.snap_date);
    const cost = contributions
      .filter((c) => c.portfolio_id === s.portfolio_id && c.contribution_date <= s.snap_date)
      .reduce((total, c) => total + c.amount, 0);
    byDate.set(s.snap_date, sum === null || cost === 0 ? null : (sum ?? 0) + cost);
  }
  return points.map((p) => ({ ...p, invested: byDate.get(p.date) ?? null }));
}
