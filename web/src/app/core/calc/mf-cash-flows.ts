import { fyLabel, fyStart, inPortfolios, isoDate, parseIsoDate } from './common';
import { MfTransactionInput, mfPositionKey } from './mf-transactions';

export type CashFlowView = 'monthly' | 'calendar' | 'financial';

export interface MfCashFlowTotals {
  sip: number;
  redeemed: number;
  switchedOut: number;
  missingAmounts: number;
  reversals: number;
}

export interface MfCashFlowPeriod extends MfCashFlowTotals {
  key: string;
  label: string;
}

const categories = new Map<string, 'sip' | 'redeemed' | 'switchedOut'>([
  ['PURCHASE_SIP', 'sip'],
  ['REDEMPTION', 'redeemed'],
  ['SWITCH_OUT', 'switchedOut'],
]);

export interface MfCashFlowInput extends MfTransactionInput {
  units: number | null;
  nav: number | null;
  balance: number | null;
}

export function reportTransactions(
  transactions: readonly MfCashFlowInput[],
  portfolioIds: readonly string[],
  today: string,
): MfTransactionInput[] {
  const scoped = inPortfolios(transactions, portfolioIds).filter(
    (row) => row.transaction_date <= today,
  );
  const matches = new Map<string, { purchases: MfCashFlowInput[]; reversals: MfCashFlowInput[] }>();
  for (const row of scoped) {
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

  return scoped
    .filter(
      (row) =>
        categories.has(row.transaction_type) ||
        (row.transaction_type === 'REVERSAL' && !explainedReversals.has(row)),
    )
    .map((row) => (cancelledPurchases.has(row) ? { ...row, amount: 0 } : row));
}

function reversalKey(row: MfCashFlowInput): string | null {
  const { amount, balance, nav, units, transaction_type: type } = row;
  if (amount === null || amount === 0 || balance === null || nav === null || units === null) {
    return null;
  }
  if (
    type === 'REVERSAL'
      ? units >= 0
      : units <= 0 || (type !== 'PURCHASE' && type !== 'PURCHASE_SIP')
  ) {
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

export function cashFlowTotals(rows: readonly MfTransactionInput[]): MfCashFlowTotals {
  const totals = { sip: 0, redeemed: 0, switchedOut: 0, missingAmounts: 0, reversals: 0 };
  for (const row of rows) {
    const category = categories.get(row.transaction_type);
    if (row.transaction_type === 'REVERSAL') totals.reversals++;
    if (!category) continue;
    if (row.amount === null) totals.missingAmounts++;
    else totals[category] += Math.abs(row.amount);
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
  rows: readonly MfTransactionInput[],
  view: CashFlowView,
  financialYear: number,
  today: string,
): MfCashFlowPeriod[] {
  const groups = groupBy(rows, (row) => cashFlowPeriodKey(row.transaction_date, view));
  if (view === 'monthly') {
    const keys = Array.from({ length: 12 }, (_, index) => {
      const month = index + 4;
      return isoDate(financialYear + Math.floor((month - 1) / 12), ((month - 1) % 12) + 1, 1);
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

export function cashFlowBreakdown(rows: readonly MfTransactionInput[]) {
  return groupBy(rows, (row) => row.portfolio_id);
}

export function cashFlowFolios(rows: readonly MfTransactionInput[]) {
  return [...groupBy(rows, mfPositionKey)]
    .map(([key, transactions]) => ({
      key,
      name: transactions[0].scheme_name,
      folio: transactions[0].folio,
      ...cashFlowTotals(transactions),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.folio.localeCompare(b.folio));
}
