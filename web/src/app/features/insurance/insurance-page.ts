import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { TagModule } from '@openng/optimus-ui/tag';
import { TextareaModule } from '@openng/optimus-ui/textarea';
import { fyLabel, fyStart, inPortfolios, localIsoDate } from '../../core/calc/common';
import { datesAfterPayment, insuranceTotals } from '../../core/calc/insurance';
import { paymentTotals } from '../../core/calc/insurance-payments';
import { InsuranceService } from '../../core/data/insurance.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatDate, numberInputText } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { ActionMenu } from '../../shared/ui/action-menu';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListFilters, listFilter } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { StatCard } from '../../shared/ui/stat-card';
import {
  FREQUENCY_OPTIONS,
  INSURER_MAX,
  NOMINEE_MAX,
  PLAN_MAX,
  POLICY_NOTES_MAX,
  POLICY_NUMBER_MAX,
  POLICY_TYPE_OPTIONS,
  PolicyForm,
  emptyPolicyForm,
  policyFields,
  policyFormFrom,
  validatePolicyForm,
} from './insurance-form';
import { PolicyRow, STATUS_TAGS, nextPremium, policyRows } from './insurance-rows';
import { PaymentFields } from './payment-fields';
import { PaymentForm, validatePaymentForm } from './payment-form';
import { PremiumPayments } from './premium-payments';

type PolicyTab = 'current' | 'ended';

/** Insurance: cover and premium totals, policies by next premium date, add/edit/mark paid. */
@Component({
  selector: 'app-insurance-page',
  imports: [
    ActionMenu,
    ButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DateInput,
    EditDialog,
    EmptyState,
    ErrorState,
    FormsModule,
    InputTextModule,
    ListFilters,
    ListSkeleton,
    MoneyPipe,
    NgTemplateOutlet,
    PaymentFields,
    PremiumPayments,
    SelectModule,
    StatCard,
    TabsModule,
    TagModule,
    TextareaModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './insurance-page.html',
  styleUrl: './insurance-page.scss',
})
export class InsurancePage {
  protected readonly insurance = inject(InsuranceService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  private readonly document = inject(DOCUMENT);
  private readonly today = localIsoDate();

  protected readonly typeOptions = POLICY_TYPE_OPTIONS;
  protected readonly frequencyOptions = FREQUENCY_OPTIONS;
  protected readonly max = {
    insurer: INSURER_MAX,
    plan: PLAN_MAX,
    number: POLICY_NUMBER_MAX,
    nominee: NOMINEE_MAX,
    notes: POLICY_NOTES_MAX,
  };
  protected readonly date = formatDate;

  protected readonly dialog = new DialogForm<PolicyForm>('Policy');
  /** Mark paid: the payment of the premium that is due on the policy `editingId`. */
  protected readonly pay = new DialogForm<PaymentForm>('Payment');
  /** The policy just paid, until its dialog has closed. */
  private paidPolicy: string | null = null;
  protected readonly payRow = computed(
    () => this.rows().current.find((r) => r.id === this.pay.editingId()) ?? null,
  );
  protected readonly fields = computed(() => policyFields(this.dialog.form()));

  protected readonly tab = signal<PolicyTab>('current');
  protected readonly sort = signal<Sort>({ key: 'nextDue', order: 1 });
  protected readonly type = signal('');
  private readonly shownNumbers = signal<ReadonlySet<string>>(new Set());

  protected readonly showPortfolio = computed(() => this.portfolios.scopeIds().length > 1);
  private readonly names = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );
  protected readonly totals = computed(() =>
    insuranceTotals(this.insurance.policies(), this.portfolios.scopeIds(), this.today),
  );
  protected readonly year = fyLabel(fyStart(this.today));
  /** Payments on every policy in view, ended ones included. */
  protected readonly paid = computed(() => {
    const policies = inPortfolios(this.insurance.policies(), this.portfolios.scopeIds());
    const ids = new Set(policies.map((p) => p.id));
    return paymentTotals(
      this.insurance.payments().filter((p) => ids.has(p.policy_id)),
      this.today,
    );
  });
  private readonly paymentsFor = signal<string | null>(null);
  /** The policy whose payments are open; null once it is deleted or out of view. */
  protected readonly paymentsRow = computed(() => {
    const id = this.paymentsFor();
    const { current, ended } = this.rows();
    return [...current, ...ended].find((r) => r.id === id) ?? null;
  });
  protected readonly rows = computed(() =>
    policyRows(this.insurance.policies(), this.portfolios.scopeIds(), this.names(), this.today),
  );
  protected readonly isEmpty = computed(
    () => !this.rows().current.length && !this.rows().ended.length,
  );
  protected readonly next = computed(() => nextPremium(this.rows().current));
  protected readonly visible = computed(() => {
    const type = this.type();
    const rows = this.rows()[this.tab()].filter((r) => !type || r.policy.policy_type === type);
    return sortRows(rows, this.sort());
  });
  protected readonly emptyMessage = computed(() => {
    if (this.type()) return 'No policies match this filter.';
    return this.tab() === 'ended' ? 'No policies have ended.' : 'No current policies.';
  });
  protected readonly filters = computed(() => [
    listFilter(
      'Type',
      [{ label: 'All types', value: '' }, ...POLICY_TYPE_OPTIONS],
      this.type(),
      (value: string) => this.type.set(value),
    ),
  ]);

  protected readonly columns: Column<PolicyRow>[] = [
    { key: 'name', header: 'Policy', type: 'custom', sortable: true },
    { key: 'type', header: 'Type' },
    { key: 'cover', header: 'Cover', type: 'money' },
    { key: 'premium', header: 'Premium', type: 'custom', alignEnd: true, sortable: true },
    { key: 'nextDue', header: 'Next premium', type: 'custom', sortable: true },
    { key: 'endDate', header: 'Cover ends', type: 'custom', sortable: true },
    { key: 'status', header: 'Status', type: 'custom' },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ];

  protected count(n: number): string {
    if (!n) return 'No policies';
    return n === 1 ? '1 policy' : `${n} policies`;
  }

  protected statusTag(row: PolicyRow): (typeof STATUS_TAGS)[PolicyRow['status']] {
    return STATUS_TAGS[row.status];
  }

  protected selectTab(value: string | number | undefined): void {
    if (value === 'current' || value === 'ended') this.tab.set(value);
  }

  protected isNumberShown(id: string): boolean {
    return this.shownNumbers().has(id);
  }

  protected toggleNumber(id: string): void {
    this.shownNumbers.update((shown) => {
      const next = new Set(shown);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected payments(row: PolicyRow): void {
    this.paymentsFor.set(row.id);
  }

  /** Focuses the policy's button again (WCAG 2.4.3); saving a payment redraws the table. */
  protected closePayments(): void {
    const id = this.paymentsFor();
    this.paymentsFor.set(null);
    this.focusPayments(id);
  }

  protected paymentCount(n: number): string {
    if (!n) return 'No payments';
    return n === 1 ? '1 payment' : `${n} payments`;
  }

  protected add(): void {
    this.dialog.show(
      emptyPolicyForm(this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? ''),
    );
  }

  protected edit(row: PolicyRow): void {
    this.dialog.show(policyFormFrom(row.policy), row.id);
  }

  protected save(): void {
    void this.dialog.submit(
      (form) => validatePolicyForm(form, !this.dialog.isEdit()),
      (value, id) => this.insurance.save(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.insurance.remove(id));
  }

  protected markPaid(row: PolicyRow): void {
    this.pay.show(
      {
        paidOn: this.today,
        amount: numberInputText(row.premium),
        due: row.nextDue ?? '',
      },
      row.id,
    );
  }

  /** Records the payment and moves the due date on; Undo reverses both. */
  protected async savePaid(): Promise<void> {
    const policy = this.payRow()?.policy;
    if (!policy) return;
    const { errors, value } = validatePaymentForm(this.pay.form(), this.today);
    this.pay.errors.set(errors);
    if (!value) return;
    const dates = datesAfterPayment(policy);
    const next = dates.next_due_date
      ? `next due ${formatDate(dates.next_due_date)}`
      : 'no premiums left';
    let payment = '';
    await this.pay.run(
      `Premium paid, ${next}`,
      async () => {
        const { error, paymentId } = await this.insurance.payPremium(policy, value, dates);
        payment = paymentId ?? '';
        if (!error) this.paidPolicy = policy.id;
        return error;
      },
      () => this.insurance.undoPremium(payment, policy.end_date),
    );
  }

  /** Mark paid may be gone once the premium is paid, so focus moves to the policy's payments. */
  protected focusAfterPaying(): void {
    if (this.paidPolicy) this.focusPayments(this.paidPolicy);
    this.paidPolicy = null;
  }

  private focusPayments(id: string | null): void {
    this.document.querySelector<HTMLElement>(`[data-payments="${id}"]`)?.focus();
  }
}
