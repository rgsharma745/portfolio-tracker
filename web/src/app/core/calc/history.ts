import { daysBetween } from './common';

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

// Combine the daily snapshots of every portfolio in scope, keeping zero and negative days.
export function dailyHistory<T extends { portfolio_id: string; snap_date: string }>(
  snapshots: readonly T[],
  portfolioIds: readonly string[],
  range: HistoryRange,
  today: string,
  valueOf: (snapshot: T) => number,
): HistoryPoint[] {
  const ids = new Set(portfolioIds);
  const days = HISTORY_RANGE_DAYS[range];
  const byDate = new Map<string, number>();
  for (const s of snapshots) {
    if (!ids.has(s.portfolio_id)) continue;
    if (days !== null && daysBetween(s.snap_date, today) > days) continue;
    const value = valueOf(s);
    byDate.set(s.snap_date, (byDate.get(s.snap_date) ?? 0) + value);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
}
