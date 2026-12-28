import { PolicyInput } from './insurance';
import { PremiumPayment, paymentTotals, unrecordedPremiums } from './insurance-payments';

const TODAY = '2026-12-28';

const policy = (overrides: Partial<PolicyInput> = {}): PolicyInput => ({
  policy_type: 'term',
  cover_amount: 1_000_000,
  premium: 12_000,
  premium_frequency: 'yearly',
  start_date: '2023-04-05',
  next_due_date: '2027-04-05',
  last_premium_date: null,
  end_date: null,
  ...overrides,
});

const paid = (paid_on: string, due_date: string | null = null, amount = 100): PremiumPayment => ({
  policy_id: 'a',
  paid_on,
  amount,
  due_date,
});

describe('paymentTotals', () => {
  it('adds payments up, in all and for this financial year', () => {
    const rows = [paid('2026-03-31'), paid('2026-04-01', null, 50.5), paid('2020-01-01')];
    expect(paymentTotals(rows, TODAY)).toEqual({
      total: 250.5,
      count: 3,
      thisYear: 50.5,
      thisYearCount: 1,
      lastPaidOn: '2026-04-01',
    });
    expect(paymentTotals([], TODAY)).toMatchObject({ total: 0, count: 0, lastPaidOn: null });
  });
});

describe('unrecordedPremiums', () => {
  it('lists each premium from the start date up to the next one due', () => {
    expect(unrecordedPremiums(policy(), [], TODAY)).toEqual([
      '2023-04-05',
      '2024-04-05',
      '2025-04-05',
      '2026-04-05',
    ]);
  });

  it('leaves out premiums with a payment, matching typed ones to the nearest date', () => {
    const rows = [paid('2024-05-20', '2024-04-05'), paid('2025-03-28')];
    expect(unrecordedPremiums(policy(), rows, TODAY)).toEqual(['2023-04-05', '2026-04-05']);
  });

  it('still counts a payment after the dates of the policy were corrected', () => {
    const moved = policy({ start_date: '2025-04-07', next_due_date: '2027-04-07' });
    const rows = [paid('2025-04-05', '2025-04-05'), paid('2026-04-05', '2026-04-05')];
    expect(unrecordedPremiums(moved, rows, TODAY)).toEqual([]);
  });

  it('does not take a premium paid ahead for the one before it', () => {
    const ahead = policy({ start_date: '2026-01-05', next_due_date: '2028-01-05' });
    const rows = [paid(TODAY, '2027-01-05')];
    expect(unrecordedPremiums(ahead, rows, TODAY)).toEqual(['2026-01-05']);
  });

  it('counts back from the due date when it is not on the start date', () => {
    const shifted = policy({ start_date: '2023-04-20', next_due_date: '2027-04-05' });
    expect(unrecordedPremiums(shifted, [], TODAY)).toEqual([
      '2023-04-20',
      '2024-04-05',
      '2025-04-05',
      '2026-04-05',
    ]);
  });

  it('keeps month ends on a monthly policy, across a year', () => {
    const monthly = policy({
      premium_frequency: 'monthly',
      start_date: '2025-10-31',
      next_due_date: '2026-02-28',
    });
    expect(unrecordedPremiums(monthly, [], TODAY)).toEqual([
      '2025-10-31',
      '2025-11-30',
      '2025-12-31',
      '2026-01-31',
    ]);
  });

  it('never lists the premium that is due, an overdue one included', () => {
    const late = policy({ start_date: '2025-12-01', next_due_date: '2026-12-01' });
    expect(unrecordedPremiums(late, [], TODAY)).toEqual(['2025-12-01']);
    const first = policy({ start_date: '2026-12-01', next_due_date: '2026-12-01' });
    expect(unrecordedPremiums(first, [], TODAY)).toEqual([]);
  });

  it('includes the final premium of a paid-up policy, but nothing after today', () => {
    const paidUp = policy({ next_due_date: null, last_premium_date: '2025-04-05' });
    expect(unrecordedPremiums(paidUp, [], TODAY)).toEqual([
      '2023-04-05',
      '2024-04-05',
      '2025-04-05',
    ]);
    const ahead = policy({ next_due_date: null, last_premium_date: '2028-04-05' });
    expect(unrecordedPremiums(ahead, [], TODAY).at(-1)).toBe('2026-04-05');
  });

  it('stops at the end of the policy, or today, without a final premium date', () => {
    const ended = policy({ next_due_date: null, end_date: '2025-04-05' });
    expect(unrecordedPremiums(ended, [], TODAY)).toEqual(['2023-04-05', '2024-04-05']);
    expect(unrecordedPremiums(policy({ next_due_date: null }), [], TODAY)).toHaveLength(4);
  });

  it('has a single premium on the start date when it is paid once', () => {
    const once = policy({ premium_frequency: 'one_time', next_due_date: null });
    expect(unrecordedPremiums(once, [], TODAY)).toEqual(['2023-04-05']);
    expect(unrecordedPremiums(once, [paid('2023-04-01')], TODAY)).toEqual([]);
  });
});
