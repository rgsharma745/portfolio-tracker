import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  InsurancePayment,
  InsurancePolicy,
  InsuranceService,
} from '../../core/data/insurance.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { policyRows } from './insurance-rows';
import { PastPremium, PastPremiumErrors, PastPremiumsForm, PaymentForm } from './payment-form';
import { PremiumPayments } from './premium-payments';

const policy = {
  id: 'a',
  portfolio_id: 'p1',
  policy_type: 'term',
  insurer: 'Sample Life',
  premium: 12_000,
  premium_frequency: 'yearly',
  start_date: '2023-04-05',
  next_due_date: '2026-04-05',
  last_premium_date: null,
  end_date: null,
} as InsurancePolicy;
const recorded = {
  id: 'x',
  policy_id: 'a',
  paid_on: '2024-04-02',
  amount: 11_000,
  due_date: '2024-04-05',
} as InsurancePayment;

interface Api {
  payments(): InsurancePayment[];
  listOpen(): boolean;
  unrecorded(): string[];
  payment: DialogForm<PaymentForm>;
  past: { form(): PastPremiumsForm; open(): boolean };
  setPeriod(change: Partial<PastPremiumsForm>): void;
  setEach(each: string): void;
  emptyPeriodText(): string;
  pastErrors(): PastPremiumErrors;
  add(): void;
  edit(payment: InsurancePayment): void;
  save(): void;
  remove(): void;
  fillPast(): void;
  setPast(due: string, change: Partial<PastPremium>): void;
  savePast(): void;
}

function setup() {
  const service = {
    payments: signal([recorded, { ...recorded, id: 'y', policy_id: 'b' }]),
    addPayments: vi.fn(() => Promise.resolve(null)),
    updatePayment: vi.fn(() => Promise.resolve(null)),
    removePayment: vi.fn(() => Promise.resolve(null)),
  };
  const show = vi.fn();
  TestBed.configureTestingModule({
    imports: [PremiumPayments],
    providers: [
      { provide: InsuranceService, useValue: service },
      { provide: SuccessNotifications, useValue: { show } },
    ],
  });
  const fixture = TestBed.createComponent(PremiumPayments);
  const { current } = policyRows([policy], ['p1'], new Map(), '2026-01-01');
  fixture.componentRef.setInput('row', current[0]);
  TestBed.tick();
  return { api: fixture.componentInstance as unknown as Api, service, show };
}

describe('PremiumPayments', () => {
  it('shows only the payments of its policy and finds the missing premiums', () => {
    const { api } = setup();
    expect(api.payments().map((p) => p.id)).toEqual(['x']);
    expect(api.unrecorded()).toEqual(['2023-04-05', '2025-04-05']);
    expect(api.listOpen()).toBe(true);
  });

  it('adds, corrects and deletes one payment, then returns to the list', async () => {
    const { api, service } = setup();
    api.add();
    expect(api.listOpen()).toBe(false);
    api.save();
    expect(service.addPayments).not.toHaveBeenCalled();
    api.payment.set('paidOn', '2025-04-01');
    api.payment.set('due', '2026-04-05');
    api.save();
    expect(api.payment.errors().due).toContain('Use Mark paid');
    api.payment.set('due', '2025-04-05');
    api.save();
    await vi.waitFor(() => expect(api.listOpen()).toBe(true));
    expect(service.addPayments).toHaveBeenCalledWith([
      { policy_id: 'a', paid_on: '2025-04-01', amount: 12_000, due_date: '2025-04-05' },
    ]);

    api.edit(recorded);
    api.payment.set('amount', '11,500');
    api.save();
    await vi.waitFor(() => expect(api.listOpen()).toBe(true));
    expect(service.updatePayment).toHaveBeenCalledWith('x', {
      paid_on: '2024-04-02',
      amount: 11_500,
      due_date: '2024-04-05',
    });

    api.edit(recorded);
    api.remove();
    await vi.waitFor(() => expect(service.removePayment).toHaveBeenCalledWith('x'));
  });

  it('saves the ticked past premiums with their own amounts', async () => {
    const { api, service, show } = setup();
    api.fillPast();
    api.setPast('2023-04-05', { amount: '' });
    api.savePast();
    expect(api.pastErrors()).toEqual({ '2023-04-05': { amount: 'Enter the amount.' } });
    expect(service.addPayments).not.toHaveBeenCalled();

    api.setPast('2023-04-05', { amount: '10,000', paidOn: '2023-04-02' });
    api.setPast('2025-04-05', { include: false });
    api.savePast();
    await vi.waitFor(() => expect(api.past.open()).toBe(false));
    expect(service.addPayments).toHaveBeenCalledWith([
      { policy_id: 'a', paid_on: '2023-04-02', due_date: '2023-04-05', amount: 10_000 },
    ]);
    expect(show).toHaveBeenCalledWith('1 payment saved');

    api.fillPast();
    for (const { due } of api.past.form().rows) api.setPast(due, { include: false });
    api.savePast();
    expect(service.addPayments).toHaveBeenCalledOnce();
  });

  it('fills in a period paid at another frequency', () => {
    const { api } = setup();
    api.fillPast();
    const form = () => api.past.form();
    api.setPeriod({ frequency: 'monthly' });
    // Its amount and end are not known, so nothing is listed yet
    expect(form()).toMatchObject({ frequency: 'monthly', each: '', to: '', rows: [] });
    expect(api.emptyPeriodText()).toContain('Pick both dates');

    api.setEach('1,000');
    api.setPeriod({ to: '2023-07-31' });
    expect(form().rows.map((r) => [r.due, r.amount])).toEqual([
      ['2023-04-05', '1,000'],
      ['2023-05-05', '1,000'],
      ['2023-06-05', '1,000'],
      ['2023-07-05', '1,000'],
    ]);

    // Corrections survive a change of dates
    api.setPast('2023-05-05', { amount: '1,100' });
    api.setPeriod({ to: '2023-05-31' });
    expect(form().rows.map((r) => r.amount)).toEqual(['1,000', '1,100']);

    api.setPeriod({ to: '2023-04-01' });
    expect(api.emptyPeriodText()).toBe('No premiums to add in this period.');

    api.setPeriod({ frequency: 'yearly' });
    expect(form().each).toBe('12000');
    expect(form().rows.map((r) => r.due)).toEqual(['2023-04-05', '2025-04-05']);
  });
});
