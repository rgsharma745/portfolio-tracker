import type { InsurancePaymentInput } from '../../core/data/insurance.service';
import { numberInputText, parseDecimal } from '../../shared/format/number';
import { FormErrors, nonNegative, onlyErrors } from '../../shared/format/validation';

export interface PaymentForm {
  /** `YYYY-MM-DD`, or empty. */
  paidOn: string;
  amount: string;
}

export function validatePaymentForm(
  form: PaymentForm,
  today: string,
): {
  errors: FormErrors<PaymentForm>;
  value: Pick<InsurancePaymentInput, 'paid_on' | 'amount'> | null;
} {
  const amount = parseDecimal(form.amount);
  const errors = onlyErrors<PaymentForm>({
    paidOn: paidOnError(form.paidOn, today),
    amount: amountError(amount),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return { errors, value: { paid_on: form.paidOn, amount: amount as number } };
}

/** One past premium offered for saving; `include` is its tick box. */
export interface PastPremium {
  due: string;
  amount: string;
  include: boolean;
}

export function pastPremiumRows(dues: readonly string[], premium: number): PastPremium[] {
  return dues.map((due) => ({ due, amount: numberInputText(premium), include: true }));
}

/** The ticked premiums as payments made on their due date, or the errors by due date. */
export function validatePastPremiums(
  rows: readonly PastPremium[],
  policyId: string,
): { errors: Record<string, string>; value: InsurancePaymentInput[] | null } {
  const errors: Record<string, string> = {};
  const value = rows
    .filter((row) => row.include)
    .map((row) => {
      const amount = parseDecimal(row.amount);
      const error = amountError(amount);
      if (error) errors[row.due] = error;
      return {
        policy_id: policyId,
        paid_on: row.due,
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
