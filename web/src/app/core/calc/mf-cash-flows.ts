import { fyLabel, fyStart, inPortfolios, isoDate, parseIsoDate } from './common';
import { MfRealizedExit, realizedMfExits } from './mf-realized';
import { MfTransactionInput, mfPaid, mfPositionKey } from './mf-transactions';

export type CashFlowYear = 'calendar' | 'financial';
export type CashFlowView = 'monthly' | CashFlowYear;

export interface MfCashFlowTotals {
  sip: number;
  redeemed: number;
  switchedOut: number;
  missingAmounts: number;
  reversals: number;
  redemptionPl: number | null;
  switchOutPl: number | null;
  redemptionCost: number | null;
  switchOutCost: number | null;
  redemptionCount: number;
  switchOutCount: number;
  missingBasis: number;
}

export interface MfCashFlowPeriod extends MfCashFlowTotals {
  key: string;
  label: string;
}

const categories = new Map<string, 'sip' | 'redeemed' | 'switchedOut'>([
  ['PURCHASE_SIP', 'sip'],
  ['PURCHASE', 'sip'],
  ['REDEMPTION', 'redeemed'],
  ['SWITCH_OUT', 'switchedOut'],
]);

export interface MfCashFlowInput extends MfTransactionInput {
  units: number | null;
  nav: number | null;
  balance: number | null;
}

interface MfReportTransaction extends MfTransactionInput {
  realized?: MfRealizedExit;
}

/** Purchases undone by exactly one matching same-day reversal, and those reversals. */
export function matchReversals(rows: readonly MfCashFlowInput[]): {
  cancelledPurchases: Set<MfCashFlowInput>;
  explainedReversals: Set<MfCashFlowInput>;
} {
  const matches = new Map<string, { purchases: MfCashFlowInput[]; reversals: MfCashFlowInput[] }>();
  for (const row of rows) {
    const key = reversalKey(row);
    if (key === null) continue;
    const group = matches.get(key) ?? { purchases: [], reversals: [] };
    (row.transaction_type === 'REVERSAL' ? group.reversals : group.purchases).push(row);
    matches.set(key, group);
  }

  const cancelledPurchases = new Set<MfCashFlowInput>();
  const explainedReversals = new Set<MfCashFlowInput>();
  for (const { purchases, reversals } of matches.values()) {
    if (purchases.length === 1 && reversals.length === 1) {
      cancelledPurchases.add(purchases[0]);
      explainedReversals.add(reversals[0]);
    }
  }
  return { cancelledPurchases, explainedReversals };
}

export function reportTransactions(
  transactions: readonly MfCashFlowInput[],
  portfolioIds: readonly string[],
  today: string,
): MfReportTransaction[] {
  const scoped = inPortfolios(transactions, portfolioIds).filter(
    (row) => row.transaction_date <= today,
  );
  const { cancelledPurchases, explainedReversals } = matchReversals(scoped);

  const lotHistory = scoped.filter(
    (row) => !cancelledPurchases.has(row) && !explainedReversals.has(row),
  );
  const exits = new Map(
    [...groupBy(lotHistory, mfPositionKey).values()].flatMap((rows) => [...realizedMfExits(rows)]),
  );
  return scoped
    .filter(
      (row) =>
        categories.has(row.transaction_type) ||
        (row.transaction_type === 'REVERSAL' && !explainedReversals.has(row)),
    )
    .map((row) => {
      if (cancelledPurchases.has(row)) return { ...row, amount: 0, stamp_duty: null };
      const realized = exits.get(row);
      return realized ? { ...row, realized } : row;
    });
}

function reversalKey(row: MfCashFlowInput): string | null {
  const { amount, balance, nav, units, transaction_type: type } = row;
  if (amount === null || amount === 0 || balance === null || nav === null || units === null) {
    return null;
  }
  if (type === 'REVERSAL' ? units >= 0 : units <= 0 || categories.get(type) !== 'sip') {
    return null;
  }
  // Compare the purchase's closing balance with the balance immediately before the reversal.
  const balanceAfterPurchase = type === 'REVERSAL' ? balance - units : balance;
  return JSON.stringify([
    mfPositionKey(row),
    row.transaction_date,
    Math.abs(amount),
    Math.abs(units),
    nav,
    Math.round(balanceAfterPurchase * 1_000_000),
  ]);
}

/** The totals each kind of exit adds to. */
const EXIT_TOTALS = {
  redeemed: { countKey: 'redemptionCount', costKey: 'redemptionCost', plKey: 'redemptionPl' },
  switchedOut: { countKey: 'switchOutCount', costKey: 'switchOutCost', plKey: 'switchOutPl' },
} as const;

export function cashFlowTotals(rows: readonly MfReportTransaction[]): MfCashFlowTotals {
  const totals: MfCashFlowTotals = {
    sip: 0,
    redeemed: 0,
    switchedOut: 0,
    missingAmounts: 0,
    reversals: 0,
    redemptionPl: null,
    switchOutPl: null,
    redemptionCost: null,
    switchOutCost: null,
    redemptionCount: 0,
    switchOutCount: 0,
    missingBasis: 0,
  };
  const missing = new Set<'redeemed' | 'switchedOut'>();
  for (const row of rows) {
    const category = categories.get(row.transaction_type);
    if (row.transaction_type === 'REVERSAL') totals.reversals++;
    if (!category) continue;
    const paid = mfPaid(row);
    if (paid === null) totals.missingAmounts++;
    else totals[category] += paid;
    if (category === 'sip') continue;

    const { countKey, costKey, plKey } = EXIT_TOTALS[category];
    totals[countKey]++;
    if (row.realized) {
      totals[costKey] = (totals[costKey] ?? 0) + row.realized.cost;
      totals[plKey] = (totals[plKey] ?? 0) + row.realized.profit;
    } else {
      missing.add(category);
      totals.missingBasis++;
    }
  }
  for (const category of missing) {
    const { costKey, plKey } = EXIT_TOTALS[category];
    totals[costKey] = null;
    totals[plKey] = null;
  }
  return totals;
}

export function cashFlowPeriodKey(date: string, view: CashFlowView): string {
  if (view === 'financial') return String(fyStart(date));
  return date.slice(0, view === 'monthly' ? 7 : 4);
}

function groupBy<T>(rows: readonly T[], keyFor: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyFor(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

const monthFormat = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function cashFlowPeriods(
  rows: readonly MfReportTransaction[],
  view: CashFlowView,
  yearStart: number,
  today: string,
  yearType: CashFlowYear = 'financial',
): MfCashFlowPeriod[] {
  const groups = groupBy(rows, (row) => cashFlowPeriodKey(row.transaction_date, view));
  if (view === 'monthly') {
    const keys = Array.from({ length: 12 }, (_, index) => {
      const offset = yearType === 'financial' ? index + 3 : index;
      return isoDate(yearStart + Math.floor(offset / 12), (offset % 12) + 1, 1);
    }).filter((date) => date <= today);
    return keys.map((date) => {
      const { year, month } = parseIsoDate(date);
      const key = cashFlowPeriodKey(date, view);
      return {
        key,
        label: monthFormat.format(Date.UTC(year, month - 1, 1)),
        ...cashFlowTotals(groups.get(key) ?? []),
      };
    });
  }
  return [...groups.keys()]
    .sort((a, b) => Number(b) - Number(a))
    .map((key) => ({
      key,
      label: view === 'financial' ? fyLabel(Number(key)) : key,
      ...cashFlowTotals(groups.get(key) ?? []),
    }));
}

export function cashFlowBreakdown(rows: readonly MfReportTransaction[]) {
  return groupBy(rows, (row) => row.portfolio_id);
}

export function cashFlowFolios(rows: readonly MfReportTransaction[]) {
  return [...groupBy(rows, mfPositionKey)]
    .map(([key, transactions]) => ({
      key,
      name: transactions[0].scheme_name,
      folio: transactions[0].folio,
      ...cashFlowTotals(transactions),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.folio.localeCompare(b.folio));
}
