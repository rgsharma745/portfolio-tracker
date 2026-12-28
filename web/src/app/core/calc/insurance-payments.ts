import { daysBetween, daysInMonth, fyStart, isoDate, parseIsoDate } from './common';
import { PERIOD_MONTHS, PolicyInput } from './insurance';

/** The columns the calculations read (a subset of `insurance_payments`). */
export interface PremiumPayment {
  policy_id: string;
  paid_on: string;
  amount: number;
  /** The premium date it settled; null for a payment the owner typed in. */
  due_date: string | null;
}

/** A stretch of time in which premiums were paid at one frequency; dates may be empty. */
export interface PremiumPeriod {
  frequency: string;
  from: string;
  to: string;
}

export interface PaymentTotals {
  total: number;
  count: number;
  /** Paid in the financial year (April to March) that `today` is in. */
  thisYear: number;
  thisYearCount: number;
  lastPaidOn: string | null;
}

export function paymentTotals(payments: readonly PremiumPayment[], today: string): PaymentTotals {
  const year = fyStart(today);
  const totals: PaymentTotals = {
    total: 0,
    count: payments.length,
    thisYear: 0,
    thisYearCount: 0,
    lastPaidOn: null,
  };
  for (const { amount, paid_on } of payments) {
    totals.total += amount;
    if (fyStart(paid_on) === year) {
      totals.thisYear += amount;
      totals.thisYearCount++;
    }
    if (totals.lastPaidOn === null || paid_on > totals.lastPaidOn) totals.lastPaidOn = paid_on;
  }
  return totals;
}

/**
 * Premium dates up to `today` that the policy's dates say are paid but no payment covers,
 * oldest first. With a `period`, the premiums of that time only, which may have been paid at
 * another frequency than the policy has now.
 */
export function unrecordedPremiums(
  policy: PolicyInput,
  payments: readonly PremiumPayment[],
  today: string,
  period?: PremiumPeriod,
): string[] {
  // A premium paid ahead of its date covers that date, not the one before it.
  const frequency = period?.frequency ?? policy.premium_frequency;
  const dues =
    period && frequency !== policy.premium_frequency
      ? premiumsAtFrequency(policy, period)
      : pastPremiums(policy);
  const covered = new Set(payments.map((p) => coveredPremium(dues, p, PERIOD_MONTHS[frequency])));
  return dues.filter(
    (date) =>
      date <= today &&
      !covered.has(date) &&
      (!period || (date >= period.from && date <= period.to)),
  );
}

/** Counted from the first day of the period, before the premium that is due now. */
function premiumsAtFrequency(policy: PolicyInput, period: PremiumPeriod): string[] {
  const months = PERIOD_MONTHS[period.frequency];
  if (!months || !period.from || !period.to) return [];
  const { next_due_date: next } = policy;
  return premiumsFrom(period.from, months, null).filter(
    (date) => date <= period.to && (next === null || date < next),
  );
}

/**
 * The premium a payment covers: the nearest one, so it still counts after the policy's dates
 * are corrected. It must be close enough, or the last monthly premium would pass for the first
 * yearly one: half a month from a known due date, half a period from the day it was paid.
 */
function coveredPremium(
  dues: readonly string[],
  payment: PremiumPayment,
  months: number | undefined,
): string | null {
  const paidFor = payment.due_date ?? payment.paid_on;
  const due = nearest(dues, paidFor);
  if (due === null || !months) return due;
  const days = payment.due_date === null ? months * 15.5 : 15.5;
  return Math.abs(daysBetween(due, paidFor)) <= days ? due : null;
}

/** Every premium date before the next one due, the first on the start date, oldest first. */
function pastPremiums(policy: PolicyInput): string[] {
  const { start_date: start, next_due_date: next, last_premium_date: last } = policy;
  const months = PERIOD_MONTHS[policy.premium_frequency];
  if (!months) return [start];
  if (next !== null) return premiumsBetween(start, next, months).filter((date) => date < next);
  if (last !== null) return premiumsBetween(start, last, months);
  // Paid up without a final date: premiums stop when the policy ends.
  return premiumsFrom(start, months, policy.end_date);
}

/**
 * Dates counted back from `anchor`, which is on the payment schedule. The first premium is
 * paid on the start date, so a counted date within half a period of it is the same premium.
 */
function premiumsBetween(start: string, anchor: string, months: number): string[] {
  const day = scheduleDay(anchor, start);
  const later: string[] = [];
  for (let back = 0; ; back += months) {
    const date = back === 0 ? anchor : shifted(anchor, -back, day);
    if (daysBetween(start, date) < months * 15) break;
    later.push(date);
  }
  return [start, ...later.reverse()];
}

/** A century of dates covers any policy and bounds one without an end date. */
function premiumsFrom(start: string, months: number, end: string | null): string[] {
  const { day } = parseIsoDate(start);
  return Array.from({ length: 1200 / months }, (_, i) => shifted(start, i * months, day)).filter(
    (date) => end === null || date < end,
  );
}

/** The start date's day when a small month cut `anchor` short (28 Feb for the 31st). */
function scheduleDay(anchor: string, start: string): number {
  const { year, month, day } = parseIsoDate(anchor);
  return day === daysInMonth(year, month) ? Math.max(day, parseIsoDate(start).day) : day;
}

/** `day` of the month `months` from `date`'s month, or that month's last day. */
function shifted(date: string, months: number, day: number): string {
  const from = parseIsoDate(date);
  const index = from.year * 12 + from.month - 1 + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return isoDate(year, month, Math.min(day, daysInMonth(year, month)));
}

function nearest(dates: readonly string[], to: string): string | null {
  const gap = (date: string) => Math.abs(daysBetween(date, to));
  return dates.reduce<string | null>(
    (best, date) => (best === null || gap(date) < gap(best) ? date : best),
    null,
  );
}
