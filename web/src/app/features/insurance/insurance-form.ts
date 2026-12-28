import { PolicyType, PremiumFrequency, renews } from '../../core/calc/insurance';
import type { InsurancePolicy, InsurancePolicyInput } from '../../core/data/insurance.service';
import { numberInputText, parseDecimal } from '../../shared/format/number';
import { FormErrors, nonNegative, onlyErrors } from '../../shared/format/validation';

export const INSURER_MAX = 60;
export const PLAN_MAX = 80;
export const POLICY_NUMBER_MAX = 40;
export const NOMINEE_MAX = 80;
export const POLICY_NOTES_MAX = 500;

export interface PolicyForm {
  portfolioId: string;
  policyType: PolicyType;
  insurer: string;
  planName: string;
  policyNumber: string;
  coverAmount: string;
  premium: string;
  frequency: PremiumFrequency;
  /** Dates are `YYYY-MM-DD`, or empty. */
  startDate: string;
  nextDueDate: string;
  lastPremiumDate: string;
  endDate: string;
  maturityAmount: string;
  nominee: string;
  notes: string;
}

export const POLICY_TYPE_OPTIONS: { label: string; value: PolicyType }[] = [
  { label: 'Term life', value: 'term' },
  { label: 'Life savings', value: 'savings' },
  { label: 'Health', value: 'health' },
  { label: 'Vehicle', value: 'vehicle' },
  { label: 'Other', value: 'other' },
];

export const FREQUENCY_OPTIONS: { label: string; value: PremiumFrequency }[] = [
  { label: 'Yearly', value: 'yearly' },
  { label: 'Half-yearly', value: 'half_yearly' },
  { label: 'Quarterly', value: 'quarterly' },
  { label: 'Monthly', value: 'monthly' },
  { label: 'One time', value: 'one_time' },
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyPolicyForm(portfolioId: string): PolicyForm {
  return {
    portfolioId,
    policyType: 'term',
    insurer: '',
    planName: '',
    policyNumber: '',
    coverAmount: '',
    premium: '',
    frequency: 'yearly',
    startDate: '',
    nextDueDate: '',
    lastPremiumDate: '',
    endDate: '',
    maturityAmount: '',
    nominee: '',
    notes: '',
  };
}

export function policyFormFrom(policy: InsurancePolicy): PolicyForm {
  return {
    portfolioId: policy.portfolio_id,
    policyType: policy.policy_type as PolicyType,
    insurer: policy.insurer,
    planName: policy.plan_name ?? '',
    policyNumber: policy.policy_number ?? '',
    coverAmount: numberInputText(policy.cover_amount),
    premium: numberInputText(policy.premium),
    frequency: policy.premium_frequency as PremiumFrequency,
    startDate: policy.start_date,
    nextDueDate: policy.next_due_date ?? '',
    lastPremiumDate: policy.last_premium_date ?? '',
    endDate: policy.end_date ?? '',
    maturityAmount: numberInputText(policy.maturity_amount),
    nominee: policy.nominee ?? '',
    notes: policy.notes ?? '',
  };
}

/** Which fields apply to the chosen type and payment; the rest are hidden and not saved. */
export function policyFields(form: Pick<PolicyForm, 'policyType' | 'frequency'>) {
  const recurring = form.frequency !== 'one_time';
  return {
    coverRequired: form.policyType !== 'vehicle' && form.policyType !== 'other',
    nextDue: recurring,
    lastPremium: recurring && !renews(form.policyType),
    maturityAmount: form.policyType === 'savings',
    /** Paying a renewal extends the cover. */
    endMoves: recurring && renews(form.policyType),
  };
}

/** `adding` asks for a next premium date, so a forgotten one does not read as paid up. */
export function validatePolicyForm(
  form: PolicyForm,
  adding: boolean,
): { errors: FormErrors<PolicyForm>; value: InsurancePolicyInput | null } {
  const fields = policyFields(form);
  const insurer = form.insurer.trim();
  const cover = parseDecimal(form.coverAmount);
  const premium = parseDecimal(form.premium);
  const maturityAmount = fields.maturityAmount ? parseDecimal(form.maturityAmount) : null;
  const nextDue = fields.nextDue ? form.nextDueDate : '';
  const lastPremium = fields.lastPremium ? form.lastPremiumDate : '';
  const dates = { ...form, nextDueDate: nextDue, lastPremiumDate: lastPremium };
  const errors = onlyErrors<PolicyForm>({
    portfolioId: form.portfolioId ? undefined : 'Choose a portfolio.',
    insurer: insurer ? tooLong(insurer, INSURER_MAX) : 'Enter the insurer, e.g. LIC.',
    planName: tooLong(form.planName.trim(), PLAN_MAX),
    policyNumber: tooLong(form.policyNumber.trim(), POLICY_NUMBER_MAX),
    coverAmount:
      cover === null && !fields.coverRequired ? undefined : positive(cover, 'the cover amount'),
    premium: positive(premium, 'the premium'),
    startDate: ISO_DATE.test(form.startDate) ? undefined : 'Pick the start date.',
    nextDueDate: nextDueError(dates, fields.nextDue && adding, fields.lastPremium),
    lastPremiumDate: beforeStart(lastPremium, form.startDate),
    endDate:
      form.endDate && form.startDate && form.endDate <= form.startDate
        ? 'Must be after the start date.'
        : undefined,
    maturityAmount:
      maturityAmount === null ? undefined : positive(maturityAmount, 'the maturity amount'),
    nominee: tooLong(form.nominee.trim(), NOMINEE_MAX),
    notes: tooLong(form.notes.trim(), POLICY_NOTES_MAX),
  });
  if (Object.keys(errors).length) return { errors, value: null };
  return {
    errors: {},
    value: {
      portfolio_id: form.portfolioId,
      policy_type: form.policyType,
      insurer,
      plan_name: form.planName.trim() || null,
      policy_number: form.policyNumber.trim() || null,
      cover_amount: cover,
      premium: premium as number,
      premium_frequency: form.frequency,
      start_date: form.startDate,
      next_due_date: nextDue || null,
      last_premium_date: lastPremium || null,
      end_date: form.endDate || null,
      maturity_amount: maturityAmount,
      nominee: form.nominee.trim() || null,
      notes: form.notes.trim() || null,
    },
  };
}

function nextDueError(form: PolicyForm, required: boolean, life: boolean): string | undefined {
  const { nextDueDate: due, lastPremiumDate: last } = form;
  if (!due) {
    if (!required || last) return undefined;
    return life
      ? 'Pick the next premium date, or the final premium date if every premium is paid.'
      : 'Pick the next premium date.';
  }
  if (last && due > last) return 'Must not be after the final premium date.';
  if (life && form.endDate && due >= form.endDate) return 'Must be before the policy ends.';
  return beforeStart(due, form.startDate);
}

function beforeStart(date: string, start: string): string | undefined {
  return date && start && date < start ? 'Must not be before the start date.' : undefined;
}

function positive(value: number | null, what: string): string | undefined {
  return nonNegative(value, what) ?? (value === 0 ? 'Must be more than zero.' : undefined);
}

function tooLong(text: string, max: number): string | undefined {
  return text.length > max ? `Use at most ${max} characters.` : undefined;
}
