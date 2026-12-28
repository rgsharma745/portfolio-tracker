import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { localIsoDate } from '../../core/calc/common';
import { PaymentTotals } from '../../core/calc/insurance-payments';
import {
  InsurancePayment,
  InsurancePolicy,
  InsuranceService,
} from '../../core/data/insurance.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { PolicyForm, emptyPolicyForm, policyFormFrom, validatePolicyForm } from './insurance-form';
import { DialogForm } from '../../shared/ui/dialog-form';
import {
  PaymentForm,
  pastPremiumRows,
  validatePastPremiums,
  validatePaymentForm,
} from './payment-form';
import { InsurancePage } from './insurance-page';
import { PolicyRow, nextPremium, policyRows } from './insurance-rows';

const TODAY = '2026-12-28';

function policy(overrides: Partial<InsurancePolicy> = {}): InsurancePolicy {
  return {
    id: 'a',
    owner_id: 'o1',
    portfolio_id: 'p1',
    policy_type: 'savings',
    insurer: 'Sample Life',
    plan_name: 'Sample Endowment',
    policy_number: 'SMPL-001',
    cover_amount: 1_000_000,
    premium: 24_000.5,
    premium_frequency: 'yearly',
    start_date: '2020-04-05',
    next_due_date: '2027-04-05',
    last_premium_date: '2039-04-05',
    end_date: '2040-04-05',
    maturity_amount: 1_800_000,
    nominee: 'Sample Nominee',
    notes: 'Paid online',
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

const form = (overrides: Partial<PolicyForm> = {}): PolicyForm => ({
  ...policyFormFrom(policy()),
  ...overrides,
});

describe('validatePolicyForm', () => {
  it('asks for the required fields of a new policy', () => {
    const { errors, value } = validatePolicyForm(emptyPolicyForm(''), true);
    expect(value).toBeNull();
    expect(errors).toEqual({
      portfolioId: 'Choose a portfolio.',
      insurer: 'Enter the insurer, e.g. LIC.',
      coverAmount: 'Enter the cover amount.',
      premium: 'Enter the premium.',
      startDate: 'Pick the start date.',
      nextDueDate:
        'Pick the next premium date, or the final premium date if every premium is paid.',
    });
  });

  it('saves a stored policy back unchanged', () => {
    const stored = policy();
    const { value } = validatePolicyForm(policyFormFrom(stored), false);
    expect(stored).toMatchObject(value ?? {});
    expect(value?.maturity_amount).toBe(1_800_000);
  });

  it('stores empty optional fields as null', () => {
    const { value } = validatePolicyForm(
      form({ planName: ' ', policyNumber: '', nominee: '', notes: '', endDate: '' }),
      false,
    );
    expect(value).toMatchObject({
      plan_name: null,
      policy_number: null,
      nominee: null,
      notes: null,
      end_date: null,
    });
  });

  it('does not save fields hidden by the type or the payment', () => {
    expect(validatePolicyForm(form({ policyType: 'health' }), false).value).toMatchObject({
      last_premium_date: null,
      maturity_amount: null,
      next_due_date: '2027-04-05',
    });
    expect(validatePolicyForm(form({ frequency: 'one_time' }), true).value).toMatchObject({
      last_premium_date: null,
      next_due_date: null,
    });
  });

  it('needs no cover amount for a vehicle or other policy', () => {
    const vehicle = validatePolicyForm(form({ policyType: 'vehicle', coverAmount: '' }), true);
    expect(vehicle.value?.cover_amount).toBeNull();
    const health = validatePolicyForm(form({ policyType: 'health', coverAmount: '' }), true);
    expect(health.errors.coverAmount).toBe('Enter the cover amount.');
  });

  it('lets a paid-up policy be added with its last premium, and any be edited', () => {
    expect(validatePolicyForm(form({ nextDueDate: '' }), true).errors).toEqual({});
    const noDates = form({ nextDueDate: '', lastPremiumDate: '' });
    expect(validatePolicyForm(noDates, false).errors).toEqual({});
    expect(validatePolicyForm({ ...noDates, policyType: 'health' }, true).errors).toEqual({
      nextDueDate: 'Pick the next premium date.',
    });
  });

  it.each<[string, Partial<PolicyForm>, Partial<Record<keyof PolicyForm, string>>]>([
    ['zero premium', { premium: '0' }, { premium: 'Must be more than zero.' }],
    ['zero maturity', { maturityAmount: '0' }, { maturityAmount: 'Must be more than zero.' }],
    [
      'a due date before the start',
      { nextDueDate: '2020-04-04' },
      { nextDueDate: 'Must not be before the start date.' },
    ],
    [
      'a due date after the last premium',
      { nextDueDate: '2039-04-06' },
      { nextDueDate: 'Must not be after the final premium date.' },
    ],
    [
      'a life premium after the policy ends',
      { nextDueDate: '2040-04-05', lastPremiumDate: '' },
      { nextDueDate: 'Must be before the policy ends.' },
    ],
    [
      'a last premium before the start',
      { nextDueDate: '', lastPremiumDate: '2020-04-04' },
      { lastPremiumDate: 'Must not be before the start date.' },
    ],
    [
      'an end on the start',
      { nextDueDate: '', endDate: '2020-04-05' },
      { endDate: 'Must be after the start date.' },
    ],
    ['a long name', { insurer: 'x'.repeat(61) }, { insurer: 'Use at most 60 characters.' }],
  ])('refuses %s', (_, change, expected) => {
    expect(validatePolicyForm(form(change), false).errors).toEqual(expected);
  });
});

describe('validatePaymentForm', () => {
  it('takes a past date and an amount above zero', () => {
    expect(
      validatePaymentForm({ paidOn: TODAY, amount: '12,000.50', due: '' }, TODAY).value,
    ).toEqual({
      paid_on: TODAY,
      amount: 12_000.5,
      due_date: null,
    });
    expect(validatePaymentForm({ paidOn: '', amount: '', due: '' }, TODAY).errors).toEqual({
      paidOn: 'Pick the payment date.',
      amount: 'Enter the amount.',
    });
    expect(
      validatePaymentForm({ paidOn: '2026-12-29', amount: '0', due: '' }, TODAY).errors,
    ).toEqual({
      paidOn: 'Must not be in the future.',
      amount: 'Must be more than zero.',
    });
  });

  it('checks the premium date against the policy, leaving the next one to Mark paid', () => {
    const limits = { start_date: '2024-04-05', next_due_date: '2027-04-05' };
    const check = (due: string) =>
      validatePaymentForm({ paidOn: TODAY, amount: '1', due }, TODAY, limits);
    expect(check('2026-04-05').value?.due_date).toBe('2026-04-05');
    expect(check('').value?.due_date).toBeNull();
    expect(check('2024-04-04').errors.due).toBe('Must not be before the start date.');
    expect(check('2027-04-05').errors.due).toBe(
      'Must be before the next premium, due 5 Apr 2027. Use Mark paid for that one.',
    );
    const paidUp = { ...limits, next_due_date: null };
    expect(
      validatePaymentForm({ paidOn: TODAY, amount: '1', due: '2027-04-05' }, TODAY, paidUp).errors,
    ).toEqual({});
  });
});

describe('validatePastPremiums', () => {
  const [first, second] = pastPremiumRows(['2024-04-05', '2025-04-05'], 24_000.5);

  it('saves the ticked premiums with their payment dates', () => {
    const rows = [
      { ...first, amount: '22,000', paidOn: '2024-03-30' },
      { ...second, include: false, amount: 'x' },
    ];
    expect(validatePastPremiums(rows, 'a', TODAY)).toEqual({
      errors: {},
      value: [{ policy_id: 'a', paid_on: '2024-03-30', due_date: '2024-04-05', amount: 22_000 }],
    });
  });

  it('names the premium with a wrong amount', () => {
    expect(second.amount).toBe('24000.5');
    expect(validatePastPremiums([{ ...first, amount: '' }, second], 'a', TODAY)).toEqual({
      errors: { '2024-04-05': { amount: 'Enter the amount.' } },
      value: null,
    });
    const dates = [
      { ...first, paidOn: '' },
      { ...second, paidOn: '2026-12-29' },
    ];
    expect(validatePastPremiums(dates, 'a', TODAY).errors).toEqual({
      '2024-04-05': { paidOn: 'Pick the payment date.' },
      '2025-04-05': { paidOn: 'Must not be in the future.' },
    });
  });
});

describe('policyRows', () => {
  it('splits ended policies, drops their due date and finds the first premium', () => {
    const rows = policyRows(
      [
        policy(),
        policy({ id: 'b', policy_type: 'health', next_due_date: '2026-12-25' }),
        policy({ id: 'c', end_date: '2026-12-01', next_due_date: '2026-11-01' }),
        policy({ id: 'd', portfolio_id: 'p2' }),
      ],
      ['p1'],
      new Map([['p1', 'Me']]),
      TODAY,
    );
    expect(rows.current.map((r) => [r.id, r.status, r.dueText, r.canPay])).toEqual([
      ['a', 'active', 'in 98 days', false],
      ['b', 'overdue', '3 days overdue', true],
    ]);
    expect(rows.ended.map((r) => [r.id, r.nextDue, r.dueText])).toEqual([['c', null, '']]);
    expect(nextPremium(rows.current)?.id).toBe('b');
    expect(nextPremium(rows.ended)).toBeNull();
  });
});

interface PageApi {
  visible(): PolicyRow[];
  type: { set(value: string): void };
  selectTab(value: string): void;
  emptyMessage(): string;
  markPaid(row: PolicyRow): void;
  savePaid(): Promise<void>;
  pay: DialogForm<PaymentForm>;
  add(): void;
  edit(row: PolicyRow): void;
  save(): void;
  remove(): void;
  paid(): PaymentTotals;
  payments(row: PolicyRow): void;
  paymentsRow(): PolicyRow | null;
  closePayments(): void;
}

describe('InsurancePage', () => {
  function setup(
    rows: InsurancePolicy[],
    error: string | null = null,
    payments: InsurancePayment[] = [],
  ) {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    const service = {
      loaded: signal(true),
      error: signal(null),
      policies: signal(rows),
      payments: signal(payments),
      load: vi.fn(),
      save: vi.fn(() => Promise.resolve(null)),
      payPremium: vi.fn(() => Promise.resolve({ error, paymentId: error ? null : 'pay1' })),
      undoPremium: vi.fn(() => Promise.resolve(null)),
      addPayments: vi.fn(() => Promise.resolve(null)),
      updatePayment: vi.fn(() => Promise.resolve(null)),
      removePayment: vi.fn(() => Promise.resolve(null)),
      remove: vi.fn(() => Promise.resolve(null)),
    };
    const portfolios = signal([{ id: 'p1', name: 'Me', is_active: true }]);
    const show = vi.fn();
    TestBed.configureTestingModule({
      imports: [InsurancePage],
      providers: [
        { provide: InsuranceService, useValue: service },
        { provide: SuccessNotifications, useValue: { show } },
        {
          provide: PortfolioService,
          useValue: {
            active: portfolios,
            portfolios,
            scope: signal('p1'),
            scopeIds: signal(['p1']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(InsurancePage);
    fixture.detectChanges();
    const page = fixture.componentInstance as unknown as PageApi;
    return { fixture, page, service, show, text: () => fixture.nativeElement.textContent };
  }

  // Far-off dates, so the real clock does not change the outcome.
  const far = { next_due_date: '2190-04-05', last_premium_date: null, end_date: '2199-04-05' };

  it('shows the empty state without policies', () => {
    expect(setup([]).text()).toContain('No insurance policies yet');
  });

  it('keeps the policy number hidden until it is asked for', () => {
    const { fixture, text } = setup([policy(far)]);
    expect(text()).not.toContain('SMPL-001');
    fixture.nativeElement.querySelector('.number-toggle').click();
    fixture.detectChanges();
    expect(text()).toContain('SMPL-001');
  });

  it('filters by type and lists ended policies on their own tab', () => {
    const { page } = setup([policy(far), policy({ id: 'old', end_date: '2021-04-05' })]);
    expect(page.visible().map((r) => r.id)).toEqual(['a']);
    page.type.set('health');
    expect(page.visible()).toEqual([]);
    expect(page.emptyMessage()).toBe('No policies match this filter.');
    page.type.set('');
    page.selectTab('ended');
    expect(page.visible().map((r) => r.id)).toEqual(['old']);
  });

  it('marks a premium as paid and can undo it', async () => {
    const { page, service, show } = setup([policy(far)]);
    page.markPaid(page.visible()[0]);
    expect(page.pay.form()).toEqual({
      paidOn: localIsoDate(),
      amount: '24000.5',
      due: '2190-04-05',
    });
    page.pay.set('paidOn', '2190-04-02');
    await page.savePaid();
    expect(page.pay.errors()).toEqual({ paidOn: 'Must not be in the future.' });
    expect(service.payPremium).not.toHaveBeenCalled();

    page.pay.set('paidOn', '2026-01-02');
    page.pay.set('amount', '25,000');
    await page.savePaid();
    expect(page.pay.open()).toBe(false);
    expect(service.payPremium).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'a', next_due_date: '2190-04-05' }),
      { paid_on: '2026-01-02', amount: 25_000, due_date: '2190-04-05' },
      { next_due_date: '2191-04-05', end_date: '2199-04-05' },
    );
    expect(show.mock.calls[0][0]).toBe('Premium paid, next due 5 Apr 2191');
    await show.mock.calls[0][1]();
    expect(service.undoPremium).toHaveBeenCalledWith('pay1', '2199-04-05');
  });

  it('says when the last premium was paid, and shows a failed save', async () => {
    const last = policy({ ...far, last_premium_date: '2190-04-05' });
    const paid = setup([last]);
    paid.page.markPaid(paid.page.visible()[0]);
    await paid.page.savePaid();
    expect(paid.show.mock.calls[0][0]).toBe('Premium paid, no premiums left');

    TestBed.resetTestingModule();
    const failed = setup([last], 'Could not save. Try again.');
    failed.page.markPaid(failed.page.visible()[0]);
    await failed.page.savePaid();
    expect(failed.page.pay.open()).toBe(true);
    expect(failed.page.pay.error()).toBe('Could not save. Try again.');
    expect(failed.show).not.toHaveBeenCalled();
  });

  it('saves and deletes the policy being edited', async () => {
    const { page, service } = setup([policy(far)]);
    page.add();
    page.save();
    expect(service.save).not.toHaveBeenCalled();
    page.edit(page.visible()[0]);
    page.save();
    await vi.waitFor(() => expect(service.save).toHaveBeenCalledOnce());
    expect(service.save.mock.lastCall).toEqual([
      expect.objectContaining({ insurer: 'Sample Life', next_due_date: '2190-04-05' }),
      'a',
    ]);
    page.edit(page.visible()[0]);
    page.remove();
    await vi.waitFor(() => expect(service.remove).toHaveBeenCalledWith('a'));
  });

  it('adds up this year and opens the payments of a policy', () => {
    const payment = (id: string, policy_id: string, paid_on: string): InsurancePayment => ({
      id,
      owner_id: 'o1',
      policy_id,
      paid_on,
      amount: 24_000,
      due_date: null,
      created_at: '',
      updated_at: '',
    });
    const { fixture, page, text } = setup([policy(far)], null, [
      payment('x', 'a', localIsoDate()),
      payment('y', 'a', '2021-04-05'),
      payment('z', 'other-portfolio', localIsoDate()),
    ]);
    expect(page.paid()).toMatchObject({ thisYear: 24_000, thisYearCount: 1, total: 48_000 });
    expect(text()).toContain('1 payment');
    page.payments(page.visible()[0]);
    expect(page.paymentsRow()?.id).toBe('a');
    page.closePayments();
    fixture.detectChanges();
    expect(page.paymentsRow()).toBeNull();
  });
});
