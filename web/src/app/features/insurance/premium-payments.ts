import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoFocus } from '@openng/optimus-ui/autofocus';
import { ButtonModule } from '@openng/optimus-ui/button';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { fyLabel, fyStart, localIsoDate } from '../../core/calc/common';
import { paymentTotals, unrecordedPremiums } from '../../core/calc/insurance-payments';
import { InsurancePayment, InsuranceService } from '../../core/data/insurance.service';
import { formatDate, numberInputText } from '../../shared/format/number';
import { closeOnBack } from '../../shared/ui/close-on-back';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { FREQUENCY_OPTIONS } from './insurance-form';
import { PolicyRow } from './insurance-rows';
import { PaymentFields } from './payment-fields';
import {
  PastPremium,
  PastPremiumErrors,
  PastPremiumsForm,
  PaymentForm,
  changePeriod,
  pastPremiumsForm,
  validatePastPremiums,
  validatePaymentForm,
} from './payment-form';

/**
 * One policy's premium payments: totals and the list, with a form for one payment and one that
 * fills in the premiums due before today. The forms take the list's place while open.
 */
@Component({
  selector: 'app-premium-payments',
  imports: [
    AutoFocus,
    ButtonModule,
    CardTemplate,
    CellTemplate,
    CheckboxModule,
    DataTable,
    DateInput,
    DialogModule,
    EditDialog,
    FormsModule,
    InputTextModule,
    MoneyPipe,
    PaymentFields,
    SelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './premium-payments.html',
  styleUrl: './premium-payments.scss',
})
export class PremiumPayments {
  private readonly insurance = inject(InsuranceService);

  /** The policy to show; null keeps everything closed. */
  readonly row = input.required<PolicyRow | null>();
  readonly closed = output<void>();

  protected readonly today = localIsoDate();
  protected readonly year = fyLabel(fyStart(this.today));
  protected readonly date = formatDate;

  protected readonly payment = new DialogForm<PaymentForm>('Payment');
  protected readonly past = new DialogForm<PastPremiumsForm>('Payments');
  protected readonly frequencyOptions = FREQUENCY_OPTIONS.filter((o) => o.value !== 'one_time');
  /** Errors of the past premiums by due date. */
  protected readonly pastErrors = signal<PastPremiumErrors>({});

  private readonly policyId = computed(() => this.row()?.id ?? null);
  protected readonly listOpen = computed(
    () => this.row() !== null && !this.payment.open() && !this.past.open(),
  );
  protected readonly payments = computed(() =>
    this.insurance.payments().filter((p) => p.policy_id === this.policyId()),
  );
  protected readonly totals = computed(() => paymentTotals(this.payments(), this.today));
  protected readonly unrecorded = computed(() => {
    const row = this.row();
    return row ? unrecordedPremiums(row.policy, this.payments(), this.today) : [];
  });
  /** Also offered with nothing missing: earlier premiums may have been paid more often. */
  protected readonly canFillPast = computed(() => {
    const policy = this.row()?.policy;
    if (!policy) return false;
    if (policy.premium_frequency === 'one_time') return this.unrecorded().length > 0;
    return policy.start_date < this.today;
  });
  protected readonly ticked = computed(
    () => (this.past.form().rows ?? []).filter((r) => r.include).length,
  );

  protected readonly columns: Column<InsurancePayment>[] = [
    { key: 'paid_on', header: 'Paid on', type: 'date', sortable: false },
    { key: 'due_date', header: 'Premium due', type: 'custom' },
    { key: 'amount', header: 'Amount', type: 'money', sortable: false },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ];

  constructor() {
    closeOnBack(this.listOpen, () => {
      this.close();
      return true;
    });
  }

  protected close(): void {
    this.closed.emit();
  }

  protected count(n: number): string {
    return n === 1 ? '1 payment' : `${n} payments`;
  }

  protected missingText(): string {
    const missing = this.unrecorded().length;
    if (!missing) return 'No past premiums are missing.';
    if (missing === 1) return '1 past premium is not recorded.';
    return `${missing} past premiums are not recorded.`;
  }

  protected emptyPeriodText(): string {
    const { from, to } = this.past.form();
    return from && to
      ? 'No premiums to add in this period.'
      : 'Pick both dates to list the premiums paid in between.';
  }

  protected add(): void {
    const premium = this.row()?.premium ?? null;
    this.payment.show({ paidOn: '', amount: numberInputText(premium), due: '' });
  }

  protected edit(payment: InsurancePayment): void {
    this.payment.show(
      {
        paidOn: payment.paid_on,
        amount: numberInputText(payment.amount),
        due: payment.due_date ?? '',
      },
      payment.id,
    );
  }

  protected save(): void {
    const policyId = this.policyId();
    const policy = this.row()?.policy;
    if (!policyId || !policy) return;
    // A saved date stays valid after the policy's own dates were corrected.
    const saved = this.payments().find((p) => p.id === this.payment.editingId())?.due_date;
    const limits = this.payment.form().due === saved ? undefined : policy;
    void this.payment.submit(
      (form) => validatePaymentForm(form, this.today, limits),
      (value, id) =>
        id
          ? this.insurance.updatePayment(id, value)
          : this.insurance.addPayments([{ ...value, policy_id: policyId }]),
    );
  }

  protected remove(): void {
    const id = this.payment.editingId();
    if (id) void this.payment.remove(() => this.insurance.removePayment(id));
  }

  protected fillPast(): void {
    const row = this.row();
    if (!row) return;
    this.pastErrors.set({});
    this.past.show(pastPremiumsForm(row.policy, this.payments(), this.today));
  }

  protected setPeriod(change: Partial<Pick<PastPremiumsForm, 'frequency' | 'from' | 'to'>>): void {
    const row = this.row();
    if (!row) return;
    this.pastErrors.set({});
    this.past.form.update((form) =>
      changePeriod(form, change, row.policy, this.payments(), this.today),
    );
  }

  protected setEach(each: string): void {
    this.past.form.update((form) => ({
      ...form,
      each,
      rows: form.rows.map((row) => ({ ...row, amount: each })),
    }));
  }

  protected setPast(due: string, change: Partial<PastPremium>): void {
    const rows = this.past.form().rows.map((r) => (r.due === due ? { ...r, ...change } : r));
    this.past.set('rows', rows);
  }

  protected savePast(): void {
    const policyId = this.policyId();
    if (!policyId || !this.ticked()) return;
    const { errors, value } = validatePastPremiums(this.past.form().rows, policyId, this.today);
    this.pastErrors.set(errors);
    if (!value) return;
    void this.past.run(`${this.count(value.length)} saved`, () =>
      this.insurance.addPayments(value),
    );
  }
}
