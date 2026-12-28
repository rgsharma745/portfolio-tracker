import {
  PolicyInput,
  datesAfterPayment,
  insuranceTotals,
  policyStatus,
  yearlyPremium,
} from './insurance';

const TODAY = '2026-12-28';

function policy(overrides: Partial<PolicyInput> = {}): PolicyInput {
  return {
    policy_type: 'term',
    cover_amount: 10_000_000,
    premium: 12_000,
    premium_frequency: 'yearly',
    start_date: '2020-04-05',
    next_due_date: '2027-04-05',
    last_premium_date: null,
    end_date: null,
    ...overrides,
  };
}

describe('policyStatus', () => {
  it.each([
    ['2026-12-27', 'overdue'],
    ['2026-12-28', 'soon'],
    ['2027-01-27', 'soon'],
    ['2027-01-28', 'active'],
  ])('a premium due on %s is %s', (next_due_date, status) => {
    expect(policyStatus(policy({ next_due_date }), TODAY)).toBe(status);
  });

  it('is paid up without a premium left, and ending in the last 30 days of cover', () => {
    const paid = { next_due_date: null };
    expect(policyStatus(policy(paid), TODAY)).toBe('paid_up');
    expect(policyStatus(policy({ ...paid, end_date: '2027-01-28' }), TODAY)).toBe('paid_up');
    expect(policyStatus(policy({ ...paid, end_date: '2027-01-27' }), TODAY)).toBe('ending');
    expect(policyStatus(policy({ ...paid, end_date: TODAY }), TODAY)).toBe('ending');
    expect(policyStatus(policy({ ...paid, end_date: '2026-12-27' }), TODAY)).toBe('ended');
  });

  it('ends a life policy after its term, but keeps a missed renewal overdue', () => {
    const past = { next_due_date: '2026-12-20', end_date: '2026-12-19' };
    expect(policyStatus(policy(past), TODAY)).toBe('ended');
    expect(policyStatus(policy({ ...past, policy_type: 'health' }), TODAY)).toBe('overdue');
  });
});

describe('yearlyPremium', () => {
  it.each([
    ['monthly', 12_000],
    ['quarterly', 4_000],
    ['half_yearly', 2_000],
    ['yearly', 1_000],
    ['one_time', 0],
  ])('a premium of 1,000 paid %s costs %d a year', (premium_frequency, yearly) => {
    expect(yearlyPremium(policy({ premium: 1_000, premium_frequency }))).toBe(yearly);
  });

  it('is zero once every premium is paid', () => {
    expect(yearlyPremium(policy({ next_due_date: null }))).toBe(0);
  });
});

describe('datesAfterPayment', () => {
  it.each([
    ['monthly', '2027-05-05'],
    ['quarterly', '2027-07-05'],
    ['half_yearly', '2027-10-05'],
    ['yearly', '2028-04-05'],
  ])('moves a %s premium to %s', (premium_frequency, next_due_date) => {
    expect(datesAfterPayment(policy({ premium_frequency }))).toEqual({
      next_due_date,
      end_date: null,
    });
  });

  it('returns to the start day after a short month', () => {
    const monthly = { premium_frequency: 'monthly', start_date: '2026-01-31' };
    const next = (next_due_date: string) =>
      datesAfterPayment(policy({ ...monthly, next_due_date })).next_due_date;
    expect(next('2027-01-31')).toBe('2027-02-28');
    expect(next('2027-02-28')).toBe('2027-03-31');
    expect(next('2027-03-31')).toBe('2027-04-30');
    // Not the end of the month, so the typed day is meant.
    expect(next('2027-03-15')).toBe('2027-04-15');
  });

  it('clears the due date after the last premium', () => {
    const last = (last_premium_date: string) =>
      datesAfterPayment(policy({ last_premium_date })).next_due_date;
    expect(last('2028-04-05')).toBe('2028-04-05');
    expect(last('2028-04-04')).toBeNull();
  });

  it('stops life premiums at the end of the cover and leaves that date alone', () => {
    expect(datesAfterPayment(policy({ end_date: '2028-04-05' }))).toEqual({
      next_due_date: null,
      end_date: '2028-04-05',
    });
    expect(datesAfterPayment(policy({ end_date: '2050-04-05' }))).toEqual({
      next_due_date: '2028-04-05',
      end_date: '2050-04-05',
    });
  });

  it('extends the cover of a policy that renews', () => {
    const health = policy({ policy_type: 'health', end_date: '2027-04-04' });
    expect(datesAfterPayment(health)).toEqual({
      next_due_date: '2028-04-05',
      end_date: '2028-04-04',
    });
  });

  it('changes nothing when no premium is due', () => {
    const oneTime = policy({
      premium_frequency: 'one_time',
      next_due_date: null,
      end_date: '2029-04-05',
    });
    expect(datesAfterPayment(oneTime)).toEqual({ next_due_date: null, end_date: '2029-04-05' });
  });
});

describe('insuranceTotals', () => {
  const row = (portfolio_id: string, overrides: Partial<PolicyInput> = {}) => ({
    portfolio_id,
    ...policy(overrides),
  });

  it('adds life and health cover and the yearly premiums of the portfolios in view', () => {
    const rows = [
      row('me'),
      row('me', { policy_type: 'savings', cover_amount: 1_000_000, next_due_date: null }),
      row('me', { policy_type: 'health', cover_amount: 500_000, premium_frequency: 'half_yearly' }),
      row('me', { policy_type: 'vehicle', cover_amount: null, premium: 3_000 }),
      row('wife', { policy_type: 'health', cover_amount: 700_000 }),
    ];
    expect(insuranceTotals(rows, ['me'], TODAY)).toEqual({
      lifeCover: 11_000_000,
      lifeCount: 2,
      healthCover: 500_000,
      healthCount: 1,
      yearlyPremium: 39_000,
      payingCount: 3,
    });
  });

  it('leaves out ended policies, and the cover of a missed renewal but not its premium', () => {
    const ended = { end_date: '2026-12-01' };
    const rows = [
      row('me', ended),
      row('me', { ...ended, policy_type: 'health', next_due_date: '2026-12-02' }),
    ];
    expect(insuranceTotals(rows, ['me'], TODAY)).toEqual({
      lifeCover: 0,
      lifeCount: 0,
      healthCover: 0,
      healthCount: 0,
      yearlyPremium: 12_000,
      payingCount: 1,
    });
  });
});
