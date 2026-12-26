import { SuccessNotifications } from '../../shared/ui/success-notifications';
import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { TextareaModule } from '@openng/optimus-ui/textarea';
import { localIsoDate } from '../../core/calc/common';
import { EquityService } from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { DateInput } from '../../shared/ui/date-input';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { retryAdvice } from '../../core/data/connection';
import {
  AllocationInput,
  Draft,
  FieldKey,
  Fields,
  FormField,
  applyPayroll,
  buildPayload,
  emptyAllocation,
  payrollFigures,
  recordTables,
  titles,
  validateFields,
} from './equity-form';

const currencies = [
  { value: 'USD', label: 'USD' },
  { value: 'INR', label: 'INR' },
];
const markets = [
  { value: 'US', label: 'US listed' },
  { value: 'IN', label: 'India listed' },
  { value: 'PRIVATE', label: 'Private' },
];
const awards = [
  { value: 'RSU', label: 'RSU' },
  { value: 'ESOP', label: 'ESOP' },
];

/** Optional details for the Schedule FA export (docs/DATA_ENTRY.md). */
const SCHEDULE_FA_FIELDS: readonly FormField[] = [
  { key: 'countryName', label: 'Country' },
  { key: 'countryCode', label: 'Country code' },
  { key: 'address', label: 'Address' },
  { key: 'zipCode', label: 'ZIP code' },
  { key: 'nature', label: 'Nature of entity' },
];

const DATE: FormField = { key: 'date', label: 'Date', type: 'date', required: true };
const QUANTITY: FormField = {
  key: 'quantity',
  label: 'Quantity',
  type: 'decimal',
  required: true,
  positive: true,
};
const PRICE: FormField = { key: 'price', label: 'Price per share', type: 'decimal' };
const CURRENCY: FormField = {
  key: 'currency',
  label: 'Currency',
  type: 'select',
  options: currencies,
  required: true,
};
const TAX_FIELDS: readonly FormField[] = [
  { key: 'taxUnits', label: 'Shares withheld or sold for tax', type: 'decimal' },
  { key: 'taxPaid', label: 'Actual tax paid (INR)', type: 'decimal' },
];

/** The conversion rate, for amounts in USD. */
function fxFields(currency: string, frozen = false): FormField[] {
  if (currency !== 'USD') return [];
  return [
    { key: 'fx', label: 'INR per USD', type: 'decimal', required: true, positive: true, frozen },
  ];
}

function fmvField(currency: string): FormField {
  return { key: 'fmv', label: `FMV per share (${currency})`, type: 'decimal', required: true };
}

function companyFields(market: string | undefined, currency: string, frozen: boolean): FormField[] {
  const fields: FormField[] = [
    { key: 'name', label: 'Company name', required: true },
    { key: 'market', label: 'Market', type: 'select', options: markets, required: true, frozen },
  ];
  if (market === 'PRIVATE') {
    fields.push(
      { ...CURRENCY, frozen },
      { ...PRICE, label: `Manual value per share (${currency})` },
      { ...DATE, label: 'Valuation date', required: false },
    );
  } else {
    fields.push({ key: 'symbol', label: 'Ticker symbol', required: true, frozen });
  }
  if (market === 'US') fields.push(...SCHEDULE_FA_FIELDS);
  return fields;
}

function grantFields({ editing, fields }: Draft, awardCurrency: string | undefined): FormField[] {
  const option = fields.award === 'ESOP';
  const currencyNote = awardCurrency ? ` (${awardCurrency})` : '';
  const definitions: FormField[] = [
    { key: 'name', label: 'Grant ID or name', required: true },
    {
      key: 'award',
      label: 'Grant type',
      type: 'select',
      options: awards,
      required: true,
      frozen: editing,
    },
    { ...DATE, label: 'Grant date' },
    { ...QUANTITY, label: 'Granted quantity' },
    {
      ...PRICE,
      required: option,
      label: `${option ? 'Strike price' : 'Grant price'}${currencyNote}`,
    },
  ];
  if (option) {
    definitions.push({
      ...DATE,
      key: 'expiry',
      label: 'Expiry date',
      required: false,
      future: true,
    });
  }
  return definitions;
}

function exerciseFields(currency: string): FormField[] {
  return [
    { ...DATE, key: 'allotment', label: 'Allotment date (when issued)', required: false },
    CURRENCY,
    ...fxFields(currency),
    fmvField(currency),
    { ...PRICE, label: `Exercise price per share (${currency})`, required: true },
    { key: 'fees', label: `Acquisition fees (${currency})`, type: 'decimal' },
    ...TAX_FIELDS,
  ];
}

/** `fxFromPayroll`: the payroll figures give the conversion rate, so it cannot be typed. */
function rsuVestFields(currency: string, fxFromPayroll: boolean): FormField[] {
  return [
    {
      ...DATE,
      key: 'allotment',
      label: 'Allotment date (defaults to vesting date)',
      required: false,
    },
    CURRENCY,
    fmvField(currency),
    {
      key: 'perquisite',
      label: 'Perquisite value in payroll (INR)',
      type: 'decimal',
      positive: true,
    },
    ...fxFields(currency, fxFromPayroll),
    { key: 'taxRate', label: 'Tax rate (%)', type: 'decimal' },
    ...TAX_FIELDS,
  ];
}

function saleFields(currency: string): FormField[] {
  return [
    { ...DATE, label: 'Sale date' },
    CURRENCY,
    ...fxFields(currency),
    {
      ...PRICE,
      label: `Selling price per share (${currency})`,
      required: true,
      positive: true,
    },
    { key: 'fmv', label: `Brokerage (${currency})`, type: 'decimal' },
    { key: 'fees', label: `Other charges (${currency})`, type: 'decimal' },
    { key: 'bank', label: 'INR credited to bank', type: 'decimal' },
    { ...DATE, key: 'bankDate', label: 'Bank credit date', required: false },
    { key: 'notes', label: 'Notes', type: 'notes' },
  ];
}

@Component({
  selector: 'app-equity-editor',
  imports: [
    FormsModule,
    SelectModule,
    ButtonModule,
    InputTextModule,
    TextareaModule,
    DateInput,
    EditDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './equity-editor.html',
  styleUrl: './equity-editor.scss',
})
export class EquityEditor {
  private readonly equity = inject(EquityService);
  private readonly portfolios = inject(PortfolioService);
  private readonly document = inject(DOCUMENT);
  readonly initial = input.required<Draft | null>();
  readonly saleLots = input<'grants' | 'espp'>('grants');
  readonly closed = output();
  protected readonly draft = linkedSignal<Draft | null, Draft | null>({
    source: this.initial,
    // Keep the fields rendered during close so EditDialog can restore focus on hide.
    computation: (initial, previous) => initial ?? previous?.value ?? null,
  });
  /** The draft holds plain text fields, so comparing it as JSON is enough. */
  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.initial()),
  );
  private readonly notifications = inject(SuccessNotifications);
  protected readonly busy = signal(false);
  protected readonly error = linkedSignal({
    source: this.initial,
    computation: (): string | null => null,
  });
  protected readonly fieldErrors = linkedSignal({
    source: this.initial,
    computation: (): Partial<Record<FieldKey, string>> => ({}),
  });
  protected readonly allocationError = linkedSignal({
    source: this.initial,
    computation: () => false,
  });
  protected readonly today = localIsoDate();

  private readonly securities = computed(() => this.equity.ledger().securities);
  private readonly scopedGrants = computed(() => {
    const draft = this.draft();
    const ids = this.portfolios.scopeIds();
    return this.equity
      .ledger()
      .grants.filter(
        (grant) =>
          ids.includes(grant.portfolio_id) && (draft?.kind !== 'exercise' || grant.kind === 'ESOP'),
      );
  });
  private readonly grant = computed(() =>
    this.scopedGrants().find((grant) => grant.id === this.draft()?.fields.grant),
  );
  private readonly symbol = computed(() =>
    this.securities().find(
      (security) => security.id === (this.grant()?.security_id ?? this.draft()?.fields.security),
    ),
  );

  protected readonly header = computed(() => {
    const draft = this.draft();
    if (!draft) return '';
    const action = draft.editing ? 'Edit' : 'Add';
    return `${action} ${titles[draft.kind]}`;
  });

  protected readonly availableLots = computed(() => {
    const draft = this.draft();
    if (draft?.kind !== 'sale') return [];
    const ledger = this.equity.ledger();
    const previouslySold = new Map(
      ledger.saleDetails
        .filter((lot) => lot.sale_id === draft.id)
        .map((lot) => [
          lot.espp_purchase_id ? 'espp:' + lot.espp_purchase_id : lot.event_id,
          lot.quantity,
        ]),
    );
    const sources = [
      ...(this.saleLots() === 'grants' ? ledger.lots : []).map((lot) => ({
        ...lot,
        exercise: lot.kind === 'exercise',
        label: ledger.grants.find((g) => g.id === lot.grant_id)?.label ?? '',
        basis: 'FMV ' + formatMoney(lot.fmv, lot.currency === 'USD' ? 'USD' : 'INR', { digits: 2 }),
      })),
      ...(this.saleLots() === 'espp' ? this.equity.esppLots() : []).map((lot) => ({
        ...lot,
        id: 'espp:' + lot.id,
        exercise: false,
        label: 'ESPP · ' + (ledger.offerings.find((o) => o.id === lot.offering_id)?.label ?? ''),
        basis:
          lot.basis_per_share_inr === null
            ? 'Cash cost unavailable'
            : 'Cost ' + formatMoney(lot.basis_per_share_inr, 'INR', { digits: 2 }),
      })),
    ];
    return sources.flatMap((lot) => {
      const available = (lot.held_units ?? 0) + (previouslySold.get(lot.id) ?? 0);
      if (
        lot.security_id !== draft.fields.security ||
        lot.portfolio_id !== draft.fields.portfolio ||
        !lot.allotted_on ||
        lot.allotted_on > (draft.fields.date ?? '') ||
        available <= 0
      )
        return [];
      return [
        {
          id: lot.id,
          exercise: lot.exercise,
          label: `${lot.label} · ${formatDate(lot.allotted_on)} · ${lot.basis} · ${formatUnits(available, 6)} available`,
        },
      ];
    });
  });

  protected readonly fields = computed<FormField[]>(() => {
    const draft = this.draft();
    if (!draft) return [];
    const currency = draft.fields.currency ?? 'USD';
    switch (draft.kind) {
      case 'company':
        return companyFields(draft.fields.market, currency, this.companyInUse(draft));
      case 'grant':
        return [
          this.portfolioField(draft.editing),
          this.companyField(draft.editing),
          ...grantFields(draft, this.symbol()?.currency),
        ];
      case 'schedule':
        return [
          this.grantField(draft.editing),
          { ...DATE, label: 'Scheduled date', future: true },
          { ...QUANTITY, label: 'Scheduled quantity' },
        ];
      case 'vest':
        return this.vestFields(draft, currency);
      case 'exercise':
        return [
          this.grantField(draft.editing),
          { ...DATE, label: 'Exercise date' },
          { ...QUANTITY, label: 'Exercised quantity before tax' },
          ...exerciseFields(currency),
        ];
      case 'sale':
        return [
          this.portfolioField(draft.editing),
          this.companyField(draft.editing),
          ...saleFields(currency),
        ];
    }
  });

  /** A company with grants or ESPP wallets keeps its market, currency and symbol. */
  private companyInUse(draft: Draft): boolean {
    const { grants, wallets } = this.equity.ledger();
    return draft.editing && [...grants, ...wallets].some((row) => row.security_id === draft.id);
  }

  private portfolioField(frozen: boolean): FormField {
    return {
      key: 'portfolio',
      label: 'Portfolio',
      type: 'select',
      required: true,
      frozen,
      options: this.portfolios
        .active()
        .filter((p) => this.portfolios.scopeIds().includes(p.id))
        .map((p) => ({ value: p.id, label: p.name })),
    };
  }

  private companyField(frozen: boolean): FormField {
    return {
      key: 'security',
      label: 'Company',
      type: 'select',
      required: true,
      frozen,
      options: this.securities().map((s) => ({
        value: s.id,
        label: s.symbol ? `${s.name} · ${s.market}:${s.symbol}` : s.name,
      })),
    };
  }

  private grantField(frozen: boolean): FormField {
    return {
      key: 'grant',
      label: 'Grant',
      type: 'select',
      required: true,
      frozen,
      options: this.scopedGrants().map((g) => ({
        value: g.id,
        label: `${g.label} · ${this.securities().find((s) => s.id === g.security_id)?.name ?? ''} · ${this.portfolios.active().find((p) => p.id === g.portfolio_id)?.name ?? ''}`,
      })),
    };
  }

  private vestFields(draft: Draft, currency: string): FormField[] {
    const grant = this.grant();
    const rsu = grant?.kind === 'RSU';
    const tranches = this.equity.ledger().schedule.filter((s) => s.grant_id === grant?.id);
    const fields: FormField[] = [
      this.grantField(draft.editing),
      { ...DATE, label: 'Vesting date' },
      { ...QUANTITY, label: rsu ? 'Vested quantity before tax' : 'Vested quantity' },
    ];
    if (tranches.length) {
      fields.push({
        key: 'schedule',
        label: 'Scheduled tranche',
        type: 'select',
        options: tranches.map((s) => ({
          value: s.id,
          label: `${formatDate(s.scheduled_on)} · ${formatUnits(s.quantity, 6)}`,
        })),
      });
    }
    if (rsu) fields.push(...rsuVestFields(currency, payrollFigures(draft.fields).fx !== null));
    return fields;
  }

  /** For comparison with the tax the owner enters. */
  protected readonly calculatedTax = computed(() => {
    const draft = this.draft();
    const tax = draft && this.payrollHint() ? payrollFigures(draft.fields).tax : null;
    return tax === null ? null : formatMoney(tax, 'INR', { digits: 2 });
  });
  protected readonly payrollHint = computed(() =>
    this.fields().some((field) => field.key === 'perquisite'),
  );

  protected set(key: FieldKey, value: string): void {
    this.draft.update((draft) => {
      if (!draft) return draft;
      let fields: Fields = { ...draft.fields, [key]: value };
      let allocations = draft.allocations;
      if (key === 'grant') {
        const grant = this.scopedGrants().find((g) => g.id === value);
        const security = this.securities().find((s) => s.id === grant?.security_id);
        fields.schedule = '';
        fields.currency = security?.currency ?? 'USD';
        if (draft.kind === 'exercise' && !draft.editing)
          fields.price = String(grant?.grant_price ?? '');
      }
      if (key === 'currency' && draft.kind === 'exercise' && !draft.editing) {
        fields.price =
          value === this.symbol()?.currency ? String(this.grant()?.grant_price ?? '') : '';
      }
      if (draft.kind === 'sale' && (key === 'security' || key === 'portfolio')) {
        allocations = [emptyAllocation()];
        if (key === 'security') {
          fields.currency = this.securities().find((s) => s.id === value)?.currency ?? 'USD';
        }
      }
      if (
        draft.kind === 'vest' &&
        this.scopedGrants().find((g) => g.id === fields.grant)?.kind === 'RSU'
      ) {
        fields = applyPayroll(draft.fields, fields);
      }
      return { ...draft, fields, allocations };
    });
    this.fieldErrors.update((errors) => {
      const remaining = { ...errors, [key]: undefined };
      if (key === 'date') delete remaining.allotment;
      if (key === 'quantity' || key === 'taxRate') delete remaining.taxUnits;
      return remaining;
    });
    this.error.set(null);
  }

  protected changeAllocation(
    key: string,
    field: keyof Omit<AllocationInput, 'key'>,
    value: string,
  ): void {
    this.draft.update(
      (draft) =>
        draft && {
          ...draft,
          allocations: draft.allocations.map((a) =>
            a.key !== key
              ? a
              : {
                  ...a,
                  [field]: value,
                  ...(field === 'lot' ? { exercise: '', tax: '' } : {}),
                },
          ),
        },
    );
    this.allocationError.set(false);
    this.error.set(null);
  }

  protected allocationOptions(allocation: AllocationInput) {
    const picked = this.draft()?.allocations ?? [];
    return this.availableLots().filter(
      (lot) => lot.id === allocation.lot || !picked.some((a) => a.lot === lot.id),
    );
  }

  protected isExerciseLot(id: string): boolean {
    return this.availableLots().some((lot) => lot.id === id && lot.exercise);
  }

  protected addAllocation(): void {
    this.draft.update(
      (draft) =>
        draft && {
          ...draft,
          allocations: [...draft.allocations, emptyAllocation()],
        },
    );
  }

  protected removeAllocation(key: string): void {
    this.draft.update(
      (draft) =>
        draft && {
          ...draft,
          allocations: draft.allocations.filter((a) => a.key !== key),
        },
    );
  }

  protected async save(): Promise<void> {
    const draft = this.draft();
    if (!draft || this.busy()) return;
    const errors = validateFields(draft, this.fields(), this.today);
    this.fieldErrors.set(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      this.document.getElementById(`equity-${first}`)?.focus();
      return;
    }
    const payload = buildPayload(draft, this.grant());
    if (!payload) {
      this.allocationError.set(true);
      this.document.getElementById('equity-allocations')?.focus();
      return;
    }
    await this.write(
      () =>
        'sale' in payload
          ? this.equity.saveSale(payload.sale)
          : this.equity.save(payload.record, draft.id),
      'Equity entry saved',
    );
  }

  protected async remove(): Promise<void> {
    const draft = this.draft();
    if (!draft || this.busy()) return;
    await this.write(
      () => this.equity.remove(recordTables[draft.kind], draft.id, draft.fields.portfolio ?? ''),
      'Equity entry deleted',
    );
  }

  private async write(save: () => Promise<string | null>, success: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const error = await save();
      if (error) this.error.set(error);
      else {
        this.closed.emit();
        this.notifications.show(success);
      }
    } catch {
      this.error.set(`Could not save. ${retryAdvice()}`);
    } finally {
      this.busy.set(false);
    }
  }
}
