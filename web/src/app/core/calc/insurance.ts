import {
  daysBetween,
  daysInMonth,
  inPortfolios,
  isoDate,
  monthsAfter,
  parseIsoDate,
} from './common';

export type PolicyType = 'term' | 'savings' | 'health' | 'vehicle' | 'other';
export type PremiumFrequency = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'one_time';

/**
 * `soon`: a premium is due within {@link INSURANCE_SOON_DAYS}. `ending`: nothing is left to pay
 * and the cover ends within that time. `paid_up`: nothing is left to pay.
 */
export type PolicyStatus = 'overdue' | 'soon' | 'ending' | 'active' | 'paid_up' | 'ended';

/** The columns the calculations read (a subset of `insurance_policies`). */
export interface PolicyInput {
  policy_type: string;
  cover_amount: number | null;
  premium: number;
  premium_frequency: string;
  start_date: string;
  next_due_date: string | null;
  last_premium_date: string | null;
  end_date: string | null;
}

export const INSURANCE_SOON_DAYS = 30;

/** Months between premiums; a one-time premium has none. */
export const PERIOD_MONTHS: Record<string, number> = {
  monthly: 1,
  quarterly: 3,
  half_yearly: 6,
  yearly: 12,
};

/** Life cover runs for a fixed term; other policies renew, so paying extends the cover. */
export function renews(policyType: string): boolean {
  return policyType !== 'term' && policyType !== 'savings';
}

/** Whether the cover has not ended by `today`; the end date itself is still covered. */
export function isCovered(policy: Pick<PolicyInput, 'end_date'>, today: string): boolean {
  return policy.end_date === null || policy.end_date >= today;
}

export function policyStatus(policy: PolicyInput, today: string): PolicyStatus {
  const covered = isCovered(policy, today);
  const due = policy.next_due_date;
  // A renewal that was missed is still to be paid; a life policy past its term is over.
  if (!covered && (due === null || !renews(policy.policy_type))) return 'ended';
  if (due === null) {
    const ending =
      policy.end_date !== null && daysBetween(today, policy.end_date) <= INSURANCE_SOON_DAYS;
    return ending ? 'ending' : 'paid_up';
  }
  if (due < today) return 'overdue';
  return daysBetween(today, due) <= INSURANCE_SOON_DAYS ? 'soon' : 'active';
}

/** What a policy costs in a full year; 0 once nothing is left to pay. */
export function yearlyPremium(policy: PolicyInput): number {
  const months = PERIOD_MONTHS[policy.premium_frequency];
  if (!months || policy.next_due_date === null) return 0;
  return (policy.premium * 12) / months;
}

export interface PremiumDates {
  next_due_date: string | null;
  end_date: string | null;
}

/**
 * The dates after paying the premium that is due: the due date moves on one period, or is
 * cleared after the last premium. Policies that renew also move the end of their cover.
 */
export function datesAfterPayment(policy: PolicyInput): PremiumDates {
  const months = PERIOD_MONTHS[policy.premium_frequency];
  const due = policy.next_due_date;
  if (!months || due === null) return { next_due_date: null, end_date: policy.end_date };
  const next = periodAfter(due, months, policy.start_date);
  const { last_premium_date: last } = policy;
  if (last !== null && next > last) return { next_due_date: null, end_date: policy.end_date };
  if (policy.end_date === null) return { next_due_date: next, end_date: null };
  if (renews(policy.policy_type)) {
    return {
      next_due_date: next,
      end_date: periodAfter(policy.end_date, months, policy.end_date),
    };
  }
  return { next_due_date: next < policy.end_date ? next : null, end_date: policy.end_date };
}

/**
 * One period after `date`. A due date cut short by a small month (28 Feb for the 31st) goes
 * back to the start date's day when the month allows it.
 */
function periodAfter(date: string, months: number, start: string): string {
  const next = monthsAfter(date, months);
  const { year, month, day } = parseIsoDate(date);
  const startDay = parseIsoDate(start).day;
  if (day !== daysInMonth(year, month) || startDay <= day) return next;
  const to = parseIsoDate(next);
  return isoDate(to.year, to.month, Math.min(startDay, daysInMonth(to.year, to.month)));
}

export interface InsuranceTotals {
  /** Term and savings policies whose cover has not ended. */
  lifeCover: number;
  lifeCount: number;
  healthCover: number;
  healthCount: number;
  yearlyPremium: number;
  /** Policies with a premium still to pay. */
  payingCount: number;
}

export function insuranceTotals(
  policies: readonly (PolicyInput & { portfolio_id: string })[],
  portfolioIds: readonly string[],
  today: string,
): InsuranceTotals {
  const current = inPortfolios(policies, portfolioIds).filter(
    (p) => policyStatus(p, today) !== 'ended',
  );
  const covered = current.filter((p) => isCovered(p, today));
  const life = covered.filter((p) => !renews(p.policy_type));
  const health = covered.filter((p) => p.policy_type === 'health');
  const cover = (rows: readonly PolicyInput[]) =>
    rows.reduce((sum, p) => sum + (p.cover_amount ?? 0), 0);
  return {
    lifeCover: cover(life),
    lifeCount: life.length,
    healthCover: cover(health),
    healthCount: health.length,
    yearlyPremium: current.reduce((sum, p) => sum + yearlyPremium(p), 0),
    payingCount: current.filter((p) => p.next_due_date !== null).length,
  };
}
