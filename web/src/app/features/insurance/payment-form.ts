import { PremiumFrequency } from '../../core/calc/insurance';
import { unrecordedPremiums } from '../../core/calc/insurance-payments';
import type {
  InsurancePayment,
  InsurancePaymentInput,
  InsurancePolicy,
} from '../../core/data/insurance.service';
import { formatDate, numberInputText, parseDecimal } from '../../shared/format/number';
import { FormErrors, nonNegative, onlyErrors } from '../../shared/format/validation';

export type PaymentValue = Pick<InsurancePayment, 'paid_on' | 'amount' | 'due_date'>;

export interface PaymentForm {
  /** `YYYY-MM-DD`, or empty. */
  paidOn: string;
  amount: string;
  /** The premium date it pays, `YYYY-MM-DD`, or empty when not known. */
  due: string;
}

/** The policy dates a typed premium date must fit between. */
export type PremiumLimits = Pick<InsurancePolicy, 'start_date' | 'next_due_date'>;

/** Without `limits` the premium date is not checked. */
export function validatePaymentForm(
  form: PaymentForm,
  today: string,
  limits?: PremiumLimits,
): {
  errors: FormErrors<PaymentForm>;
  value: PaymentValue | null;
} {
  const amount = parseDecimal(form.amount);
  const errors = onlyErrors<PaymentForm>({
    paidOn: paidOnError(form.paidOn, today),
    amount: amountError(amount),
    due: limits && dueError(form.due, limits),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors,
    value: { paid_on: form.paidOn, amount: amount as number, due_date: form.due || null },
  };
}

/** The next premium is left to Mark paid, which also moves the policy's dates. */
function dueError(due: string, limits: PremiumLimits): string | undefined {
  if (!due) return undefined;
  if (due < limits.start_date) return 'Must not be before the start date.';
  const next = limits.next_due_date;
  if (next === null || due < next) return undefined;
  return `Must be before the next premium, due ${formatDate(next)}. Use Mark paid for that one.`;
}

/** One past premium offered for saving; `include` is its tick box. */
export interface PastPremium {
  due: string;
  /** `YYYY-MM-DD`, or empty; starts at the due date. */
  paidOn: string;
  amount: string;
  include: boolean;
}

/** What is wrong with each past premium, by due date. */
export type PastPremiumErrors = Record<string, FormErrors<PastPremium>>;

/** The period to fill in and the premiums found in it. */
export interface PastPremiumsForm {
  frequency: PremiumFrequency;
  from: string;
  to: string;
  /** Copied to every premium in the list. */
  each: string;
  rows: PastPremium[];
}

/** Starts with every premium at the policy's own frequency that has no payment. */
export function pastPremiumsForm(
  policy: InsurancePolicy,
  payments: readonly InsurancePayment[],
  today: string,
): PastPremiumsForm {
  return {
    frequency: policy.premium_frequency as PremiumFrequency,
    from: policy.start_date,
    to: today,
    each: numberInputText(policy.premium),
    rows: pastPremiumRows(unrecordedPremiums(policy, payments, today), policy.premium),
  };
}

/**
 * The form after its frequency or dates changed, with the premiums of the new period. Another
 * frequency had another premium and ended before today, so both are left for the owner to fill.
 */
export function changePeriod(
  form: PastPremiumsForm,
  change: Partial<Pick<PastPremiumsForm, 'frequency' | 'from' | 'to'>>,
  policy: InsurancePolicy,
  payments: readonly InsurancePayment[],
  today: string,
): PastPremiumsForm {
  const next = { ...form, ...change };
  if (next.frequency !== form.frequency) {
    const own = next.frequency === policy.premium_frequency;
    next.to = own ? today : '';
    next.each = own ? numberInputText(policy.premium) : '';
  }
  const dues = unrecordedPremiums(policy, payments, today, next);
  const kept = new Map(
    next.frequency === form.frequency ? form.rows.map((row) => [row.due, row]) : [],
  );
  return {
    ...next,
    rows: dues.map((due) => kept.get(due) ?? pastPremium(due, next.each)),
  };
}

export function pastPremiumRows(dues: readonly string[], premium: number): PastPremium[] {
  return dues.map((due) => pastPremium(due, numberInputText(premium)));
}

function pastPremium(due: string, amount: string): PastPremium {
  return { due, paidOn: due, amount, include: true };
}

/** The ticked premiums as payments, or the errors by due date. */
export function validatePastPremiums(
  rows: readonly PastPremium[],
  policyId: string,
  today: string,
): { errors: PastPremiumErrors; value: InsurancePaymentInput[] | null } {
  const errors: PastPremiumErrors = {};
  const value = rows
    .filter((row) => row.include)
    .map((row) => {
      const amount = parseDecimal(row.amount);
      const rowErrors = onlyErrors<PastPremium>({
        paidOn: paidOnError(row.paidOn, today),
        amount: amountError(amount),
      });
      if (Object.keys(rowErrors).length) errors[row.due] = rowErrors;
      return {
        policy_id: policyId,
        paid_on: row.paidOn,
        due_date: row.due,
        amount: amount as number,
      };
    });
  return { errors, value: Object.keys(errors).length ? null : value };
}

function paidOnError(date: string, today: string): string | undefined {
  if (!date) return 'Pick the payment date.';
  return date > today ? 'Must not be in the future.' : undefined;
}

function amountError(amount: number | null): string | undefined {
  return (
    nonNegative(amount, 'the amount') ?? (amount === 0 ? 'Must be more than zero.' : undefined)
  );
}
