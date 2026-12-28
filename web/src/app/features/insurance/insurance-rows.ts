import { inPortfolios } from '../../core/calc/common';
import { PolicyStatus, policyStatus } from '../../core/calc/insurance';
import type { InsurancePolicy } from '../../core/data/insurance.service';
import { dueLabel } from '../../shared/format/due-label';

export interface PolicyRow {
  id: string;
  policy: InsurancePolicy;
  name: string;
  plan: string | null;
  portfolio: string;
  type: string;
  cover: number | null;
  premium: number;
  frequency: string;
  nextDue: string | null;
  /** "in 12 days", "3 days overdue"; empty without a premium due. */
  dueText: string;
  endDate: string | null;
  status: PolicyStatus;
  /** Overdue or due soon: a premium further off is not offered for payment. */
  canPay: boolean;
}

const TYPE_LABELS: Record<string, string> = {
  term: 'Term life',
  savings: 'Life savings',
  health: 'Health',
  vehicle: 'Vehicle',
  other: 'Other',
};

const FREQUENCY_LABELS: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  half_yearly: 'Half-yearly',
  yearly: 'Yearly',
  one_time: 'One time',
};

export const STATUS_TAGS: Record<
  PolicyStatus,
  { label: string; severity: 'success' | 'warn' | 'danger' | 'secondary' }
> = {
  overdue: { label: 'Overdue', severity: 'danger' },
  soon: { label: 'Due soon', severity: 'warn' },
  ending: { label: 'Ends soon', severity: 'warn' },
  active: { label: 'Active', severity: 'success' },
  paid_up: { label: 'Paid up', severity: 'success' },
  ended: { label: 'Ended', severity: 'secondary' },
};

/** The policies in view, split by whether they have ended. */
export function policyRows(
  policies: readonly InsurancePolicy[],
  portfolioIds: readonly string[],
  names: ReadonlyMap<string, string>,
  today: string,
): { current: PolicyRow[]; ended: PolicyRow[] } {
  const rows = inPortfolios(policies, portfolioIds).map((policy): PolicyRow => {
    const status = policyStatus(policy, today);
    // A life policy can end with a premium date left over; nothing is due on it any more.
    const nextDue = status === 'ended' ? null : policy.next_due_date;
    return {
      id: policy.id,
      policy,
      name: policy.insurer,
      plan: policy.plan_name,
      portfolio: names.get(policy.portfolio_id) ?? '',
      type: TYPE_LABELS[policy.policy_type] ?? policy.policy_type,
      cover: policy.cover_amount,
      premium: policy.premium,
      frequency: FREQUENCY_LABELS[policy.premium_frequency] ?? policy.premium_frequency,
      nextDue,
      dueText: nextDue ? dueLabel(nextDue, today) : '',
      endDate: policy.end_date,
      status,
      canPay: status === 'overdue' || status === 'soon',
    };
  });
  return {
    current: rows.filter((r) => r.status !== 'ended'),
    ended: rows.filter((r) => r.status === 'ended'),
  };
}

/** The premium to pay first, an overdue one included. */
export function nextPremium(rows: readonly PolicyRow[]): (PolicyRow & { nextDue: string }) | null {
  const due = rows.filter((r): r is PolicyRow & { nextDue: string } => r.nextDue !== null);
  return due.reduce<(typeof due)[number] | null>(
    (first, row) => (first === null || row.nextDue < first.nextDue ? row : first),
    null,
  );
}
