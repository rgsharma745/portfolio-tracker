import { SuccessNotifications } from '../../shared/ui/success-notifications';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { daysInMonth, isoDate, localIsoDate, parseIsoDate } from '../../core/calc/common';
import { EquityService, EsppOffering, EsppWallet } from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { estimatedTax } from '../../core/calc/espp';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { formatDate, parseDecimal, formatUnits } from '../../shared/format/number';
import { DateInput } from '../../shared/ui/date-input';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EsppDraft, EsppField, esppRecord, esppTitles, validateEspp } from './espp-form';

const currencies = ['INR', 'USD'].map((value) => ({ value, label: value }));
const modes = [
  { value: 'pooled', label: 'One shared balance' },
  { value: 'offering', label: 'Separate balance for each offering' },
];
const kinds = [
  { value: 'deduction', label: 'Payroll deduction' },
  { value: 'opening', label: 'Opening balance' },
  { value: 'refund', label: 'Refund' },
  { value: 'transfer', label: 'Carry-forward to another offering' },
  { value: 'adjustment', label: 'Correction' },
];

function date(key: string, label: string, required = false, future = false): EsppField {
  return { key, label, type: 'date', required, future };
}

function decimal(key: string, label: string, required = false, positive = false): EsppField {
  return { key, label, type: 'decimal', required, positive };
}

function choice(
  key: string,
  label: string,
  options: EsppField['options'],
  required = true,
  frozen = false,
): EsppField {
  return { key, label, options, type: 'select', required, frozen };
}

type Options = NonNullable<EsppField['options']>;

function entryFields(
  v: EsppDraft['values'],
  wallet: EsppWallet | undefined,
  walletField: EsppField,
  offerings: Options,
): EsppField[] {
  return [
    walletField,
    choice('kind', 'Entry type', kinds),
    choice(
      'offering_id',
      v['kind'] === 'transfer' ? 'From offering' : 'Offering',
      offerings,
      wallet?.mode === 'offering' || v['kind'] === 'transfer',
    ),
    ...(v['kind'] === 'transfer'
      ? [
          choice(
            'to_offering_id',
            'To offering',
            offerings.filter((o) => o.value !== v['offering_id']),
          ),
        ]
      : []),
    date('posted_on', 'Posting date', true),
    {
      ...decimal(
        'amount',
        `Amount${wallet ? ' (' + wallet.currency + ')' : ''}`,
        true,
        v['kind'] !== 'adjustment',
      ),
      signed: v['kind'] === 'adjustment',
    },
    {
      key: 'reference',
      label: v['kind'] === 'adjustment' ? 'Correction reason' : 'Statement reference',
      required: v['kind'] === 'adjustment',
    },
  ];
}

function purchaseFields(
  v: EsppDraft['values'],
  wallet: EsppWallet | undefined,
  offering: EsppOffering | undefined,
  walletField: EsppField,
  offerings: Options,
): EsppField[] {
  const tracked = !!wallet && (!v['purchased_on'] || v['purchased_on'] >= wallet.tracked_from);
  const dates = [offering?.first_purchase_on, offering?.second_purchase_on].flatMap((value) =>
    value ? [{ value, label: formatDate(value) }] : [],
  );
  return [
    walletField,
    choice('offering_id', 'Offering', offerings),
    ...(dates.length ? [choice('scheduled_on', 'Expected purchase matched', dates, false)] : []),
    date('purchased_on', 'Purchase date', true),
    date('delivered_on', 'Shares delivered on'),
    decimal('quantity', 'Shares bought', true, true),
    choice('currency', 'Trade currency', currencies),
    decimal('price', `Purchase price per share (${v['currency']})`, true, true),
    decimal('fees', `Broker fees (${v['currency']})`),
    ...(tracked
      ? [
          date('funded_on', 'Wallet debit date', true),
          decimal('wallet_amount', `Wallet amount applied (${wallet.currency})`, true, true),
          date('refund_on', 'Linked refund date'),
          decimal('refund_amount', `Linked refund amount (${wallet.currency})`, false, true),
        ]
      : []),
    ...(!tracked || wallet?.currency !== 'INR'
      ? [decimal('actual_cost_inr', 'Cash cost (INR)', false, true)]
      : []),
    { key: 'reference', label: 'Broker statement reference' },
    choice('tax_method', 'Tax method', [
      { value: 'cover', label: 'Sell to cover' },
      { value: 'salary', label: 'Salary deduction' },
    ]),
    ...(v['tax_method'] === 'cover'
      ? [decimal('tax_units', 'Shares sold for tax', true, true)]
      : []),
    decimal('tax_paid_inr', 'Actual tax deducted (INR)'),
    decimal('reported_gain_inr', 'Payroll-reported ESPP gain (INR)'),
    decimal('payroll_fmv', `Payroll FMV per share (${v['currency']})`, false, true),
    ...(v['currency'] === 'USD'
      ? [
          decimal('payroll_fx', 'Payroll INR per USD', false, true),
          date('payroll_fx_on', 'Payroll FX date'),
        ]
      : []),
    decimal('payroll_cost_inr', 'Purchase cost deducted by payroll (INR)'),
    decimal('tax_basis_inr', 'Reported tax basis for all shares (INR)'),
  ];
}

@Component({
  selector: 'app-espp-editor',
  imports: [
    MoneyPipe,
    FormsModule,
    SelectModule,
    ButtonModule,
    InputTextModule,
    DateInput,
    EditDialog,
  ],
  templateUrl: './espp-editor.html',
  styleUrl: './equity-editor.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EsppEditor {
  private readonly equity = inject(EquityService);
  private readonly portfolios = inject(PortfolioService);
  private readonly document = inject(DOCUMENT);
  protected readonly taxPreview = computed(() => {
    const v = this.draft().values;
    const n = (k: string) => parseDecimal(v[k] ?? '');
    const units = v['tax_method'] === 'cover' ? n('tax_units') : 0;
    const gross = n('quantity');
    if (!gross || units === null || units < 0 || units > gross) return null;
    const payrollFx = v['currency'] === 'INR' ? 1 : n('payroll_fx');
    return {
      net: formatUnits(gross - units, 6),
      estimate:
        n('tax_paid_inr') === null ? estimatedTax(units, n('payroll_fmv'), payrollFx) : null,
    };
  });
  readonly draft = model.required<EsppDraft>();
  readonly wallets = input.required<readonly EsppWallet[]>();
  readonly closed = output();
  /** The draft as it was when the editor opened. */
  private readonly opened = linkedSignal<EsppDraft, EsppDraft>({
    source: this.draft,
    computation: (draft, previous) => previous?.value ?? draft,
  });
  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.opened()),
  );
  protected readonly today = localIsoDate();
  protected readonly visible = signal(true);
  private readonly notifications = inject(SuccessNotifications);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly title = computed(() => {
    const d = this.draft();
    return `${d.editing ? 'Edit' : 'Add'} ${esppTitles[d.table]}`;
  });
  private readonly wallet = computed(() =>
    this.wallets().find((w) => w.id === this.draft().values['wallet_id']),
  );
  private readonly offering = computed(() =>
    this.equity.ledger().offerings.find((o) => o.id === this.draft().values['offering_id']),
  );

  protected readonly fields = computed<EsppField[]>(() => {
    const { table, values: v, editing } = this.draft();
    const ledger = this.equity.ledger();
    const wallet = this.wallet();
    const walletWithOfferings = ledger.offerings.some((o) => o.wallet_id === this.draft().id);
    const portfolios = this.portfolios.active();
    const companies = ledger.securities;
    if (table === 'espp_wallets') {
      return [
        choice(
          'portfolio_id',
          'Portfolio',
          portfolios
            .filter((p) => this.portfolios.scopeIds().includes(p.id))
            .map((p) => ({ value: p.id, label: p.name })),
          true,
          editing,
        ),
        choice(
          'security_id',
          'Company',
          companies.map((s) => ({ value: s.id, label: s.name })),
          true,
          walletWithOfferings,
        ),
        choice('currency', 'Wallet currency', currencies, true, walletWithOfferings),
        choice('mode', 'Balance tracking', modes),
        date('tracked_from', 'Start tracking from', true),
      ];
    }

    const walletField = choice(
      'wallet_id',
      'ESPP wallet',
      this.wallets().map((w) => ({
        value: w.id,
        label: `${companies.find((s) => s.id === w.security_id)?.name ?? ''} · ${portfolios.find((p) => p.id === w.portfolio_id)?.name ?? ''} · ${w.currency}`,
      })),
      true,
      editing,
    );
    const offerings = ledger.offerings
      .filter((o) => o.wallet_id === wallet?.id)
      .map((o) => ({ value: o.id, label: o.label }));
    if (table === 'espp_offerings') {
      return [
        walletField,
        { key: 'label', label: 'Offering name', required: true },
        date('starts_on', 'Offering start', true, true),
        date('ends_on', 'Offering end', true, true),
        date('first_purchase_on', 'First expected purchase', false, true),
        date('second_purchase_on', 'Second expected purchase', false, true),
        { key: 'reference', label: 'Statement reference' },
      ];
    }
    if (table === 'espp_wallet_entries') {
      return entryFields(v, wallet, walletField, offerings);
    }
    return purchaseFields(v, wallet, this.offering(), walletField, offerings);
  });

  protected setField(key: string, value: string): void {
    const d = this.draft();
    const v = { ...d.values, [key]: value };
    if (key === 'wallet_id') {
      v['offering_id'] = '';
      v['to_offering_id'] = '';
      v['scheduled_on'] = '';
      const wallet = this.wallets().find((w) => w.id === value);
      const company = this.equity.ledger().securities.find((c) => c.id === wallet?.security_id);
      if (d.table === 'espp_purchases' && !d.editing) v['currency'] = company?.currency ?? 'USD';
    }
    if (key === 'offering_id') v['scheduled_on'] = '';
    if (
      key === 'purchased_on' &&
      (!v['funded_on'] || v['funded_on'] === d.values['purchased_on'])
    ) {
      v['funded_on'] = value;
    }
    if (key === 'kind' && value === 'opening') v['posted_on'] = this.wallet()?.tracked_from ?? '';
    this.draft.set({ ...d, values: v });
    this.errors.update((errors) => {
      const remaining = { ...errors };
      delete remaining[key];
      if (key === 'refund_on' || key === 'refund_amount') {
        delete remaining['refund_on'];
        delete remaining['refund_amount'];
      }
      return remaining;
    });
    this.error.set(null);
  }

  protected suggestSixMonthDates(): void {
    const d = this.draft();
    const { year, month, day } = parseIsoDate(d.values['starts_on']);
    const shifted = (months: number) => {
      const index = month - 1 + months;
      const y = year + Math.floor(index / 12);
      const m = (index % 12) + 1;
      return isoDate(y, m, Math.min(day, daysInMonth(y, m)));
    };
    const end = d.values['ends_on'] || shifted(12);
    const first = d.values['first_purchase_on'] || shifted(6);
    this.draft.set({
      ...d,
      values: {
        ...d.values,
        ends_on: end,
        first_purchase_on: first <= end ? first : '',
        second_purchase_on: d.values['second_purchase_on'] || (end > first ? end : ''),
      },
    });
    this.errors.set({});
  }

  protected async save(): Promise<void> {
    if (this.busy()) return;
    const d = this.draft();
    const errors = validateEspp(d, this.fields(), this.wallet(), this.offering(), this.today);
    this.errors.set(errors);
    const invalid = this.fields().find((field) => errors[field.key]);
    if (invalid) {
      this.document.getElementById('espp-' + invalid.key)?.focus();
      return;
    }
    await this.write(
      () => this.equity.save(esppRecord(d, this.wallet()), d.id),
      'ESPP entry saved',
    );
  }

  protected async remove(): Promise<void> {
    const d = this.draft();
    await this.write(
      () => this.equity.remove(d.table, d.id, d.values['portfolio_id']),
      'ESPP entry deleted',
    );
  }

  private async write(operation: () => Promise<string | null>, success: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const error = await operation();
      if (error) {
        this.error.set(error);
        requestAnimationFrame(() => this.document.getElementById('espp-save-error')?.focus());
      } else {
        this.visible.set(false);
        this.notifications.show(success);
      }
    } catch {
      this.error.set('Could not save the ESPP entry. Check the connection and try again.');
      requestAnimationFrame(() => this.document.getElementById('espp-save-error')?.focus());
    } finally {
      this.busy.set(false);
    }
  }
}
