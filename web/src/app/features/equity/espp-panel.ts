import { ActionMenu } from '../../shared/ui/action-menu';
import { ListFilters, ListFilter, listFilter } from '../../shared/ui/list-filters';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { localIsoDate } from '../../core/calc/common';
import {
  purchaseTax,
  taxSummary,
  purchaseReconciliation,
  walletActivity,
} from '../../core/calc/espp';
import { EquityService, EsppWallet } from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { Currency, formatMoney } from '../../shared/format/money';
import { formatDate, formatUnits, parseDecimal } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  DetailTemplate,
} from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { EmptyState } from '../../shared/ui/empty-state';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { EntryDetail, EntryDetails } from '../../shared/ui/entry-details';
import { EsppEditor } from './espp-editor';
import { EsppDraft, EsppEntity, EsppTable, editEspp, entryLabels, esppDraft } from './espp-form';

export type EsppSection = 'Offerings' | 'Wallet' | 'Purchases';

const info = (label: string, value: string): EntryDetail => ({ label, value });
const amount = (
  label: string,
  value: number | null,
  currency: Currency = 'INR',
  digits = 2,
): EntryDetail => ({ label, value: formatMoney(value, currency, { digits }) });
const grouped = (group: string, details: EntryDetail[]): EntryDetail[] =>
  details.map((detail) => ({ ...detail, group }));
const column = (detail: EntryDetail): EntryDetail => ({ ...detail, column: true });
const currency = (value: string | undefined): Currency => (value === 'USD' ? 'USD' : 'INR');
const units = (value: number | null) => formatUnits(value, 6);
const slashDate = (iso: string) => iso.split('-').reverse().join('/');
const namedByDates = (o: { label: string; starts_on: string; ends_on: string }) =>
  o.label.includes(slashDate(o.starts_on)) && o.label.includes(slashDate(o.ends_on));
interface Row {
  id: string;
  label: string;
  /** The label already spells out the start and end dates. */
  dated?: boolean;
  subtitle?: string;
  date: string;
  value: number | null;
  currency: Currency;
  table: EsppTable;
  entity: EsppEntity;
  /** Offerings: end date and purchase dates. */
  ends?: string;
  first?: EntryDetail;
  second?: EntryDetail;
  /** Wallet: balance after the entry. */
  balance?: number | null;
  /** Purchases. */
  bought?: number;
  held?: number | null;
  current?: number | null;
  /** The few figures that desktop shows as columns, always visible on a phone card. */
  facts: EntryDetail[];
  /** Longer lists, folded behind Details. */
  details: EntryDetail[];
}

@Component({
  selector: 'app-espp-panel',
  imports: [
    ActionMenu,
    ListFilters,
    FormsModule,

    InputTextModule,
    DataTable,
    DetailTemplate,
    EntryDetails,
    CellTemplate,
    CardTemplate,
    DateInput,
    MoneyPipe,
    EmptyState,
    EsppEditor,
  ],
  templateUrl: './espp-panel.html',
  styleUrl: './espp-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EsppPanel {
  readonly companyFilter = input.required<ListFilter>();
  protected readonly listFilters = computed(() => {
    const filters = [this.companyFilter()];
    const wallets = this.equity
      .ledger()
      .wallets.filter((w) => this.portfolios.scopeIds().includes(w.portfolio_id));
    if (wallets.length)
      filters.push(
        listFilter(
          'Wallet',
          (draft) =>
            wallets
              .filter((w) => !draft['Company'] || w.security_id === draft['Company'])
              .map((w) => ({ label: this.walletName(w), value: w.id })),
          this.wallet()?.id ?? '',
          (v) => this.changeWallet(v),
        ),
      );
    if (this.section() !== 'Offerings' && this.equity.ledger().offerings.length)
      filters.push(
        listFilter(
          'Offering',
          (draft) => [
            { value: '', label: 'All offerings and pooled entries' },
            ...this.equity
              .ledger()
              .offerings.filter((o) => o.wallet_id === draft['Wallet'])
              .map((o) => ({ label: o.label, value: o.id })),
          ],
          this.offeringFilter(),
          (v) => this.offeringFilter.set(v),
        ),
      );
    return filters;
  });

  private readonly equity = inject(EquityService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly today = localIsoDate();
  readonly company = input('');
  readonly section = input<EsppSection>('Offerings');
  readonly addCompany = output();
  protected readonly walletId = signal('');
  protected readonly statementDate = signal(this.today);
  protected readonly statementBalance = signal('');
  protected readonly draft = signal<EsppDraft | null>(null);
  protected readonly sort = signal<Sort>({ key: 'date', order: -1 });
  protected readonly hasCompanies = computed(() => this.equity.ledger().securities.length > 0);
  protected readonly wallets = computed(() =>
    this.equity
      .ledger()
      .wallets.filter(
        (w) =>
          this.portfolios.scopeIds().includes(w.portfolio_id) &&
          (!this.company() || w.security_id === this.company()),
      ),
  );
  protected readonly wallet = computed(
    () => this.wallets().find((w) => w.id === this.walletId()) ?? this.wallets()[0],
  );
  protected readonly walletCurrency = computed(() => currency(this.wallet()?.currency));
  protected readonly offerings = computed(() =>
    this.equity.ledger().offerings.filter((o) => o.wallet_id === this.wallet()?.id),
  );
  protected readonly offeringFilter = linkedSignal({
    source: this.offerings,
    computation: (offerings, previous): string => {
      const id = previous?.value ?? '';
      return offerings.some((offering) => offering.id === id) ? id : '';
    },
  });
  private readonly purchases = computed(() =>
    this.equity.ledger().purchases.filter((p) => p.wallet_id === this.wallet()?.id),
  );
  private readonly activity = computed(() =>
    walletActivity(this.equity.ledger().activity, this.wallet()?.id ?? ''),
  );
  protected readonly balance = computed(() => this.activity().at(-1)?.balance ?? 0);
  private readonly filteredActivity = computed(() =>
    walletActivity(this.equity.ledger().activity, this.wallet()?.id ?? '', this.offeringFilter()),
  );
  protected readonly reconciliation = computed(() => {
    const date = this.statementDate();
    const reported = parseDecimal(this.statementBalance());
    if (!date || !Number.isFinite(reported) || reported === null || reported < 0) return null;
    const rows = this.wallet()?.mode === 'offering' ? this.filteredActivity() : this.activity();
    const balance = rows.filter((a) => (a.posted_on ?? '') <= date).at(-1)?.balance ?? 0;
    return { balance, difference: balance - reported };
  });
  protected readonly columns = computed<Column<Row>[]>(() => [
    { key: 'label', header: 'Record', type: 'custom', sortable: true },
    { key: 'date', header: this.section() === 'Offerings' ? 'Start' : 'Date', type: 'date' },
    ...(this.section() === 'Offerings'
      ? ([
          { key: 'ends', header: 'End', type: 'date' },
          { key: 'first', header: 'First purchase', type: 'custom' },
          { key: 'second', header: 'Second purchase', type: 'custom' },
        ] as const)
      : [
          {
            key: 'value',
            header: this.section() === 'Wallet' ? 'Amount' : 'Broker cost',
            type: 'custom',
            sortable: true,
            alignEnd: true,
          } as const,
        ]),
    ...(this.section() === 'Wallet' &&
    (!this.offeringFilter() || this.wallet()?.mode === 'offering')
      ? [{ key: 'balance', header: 'Balance', type: 'custom', alignEnd: true } as const]
      : []),
    ...(this.section() === 'Purchases'
      ? ([
          { key: 'bought', header: 'Bought', type: 'units' },
          { key: 'held', header: 'Held', type: 'units' },
          { key: 'current', header: 'Current value', type: 'money' },
        ] as const)
      : []),
  ]);
  /** Sorting keeps every field; the table drops Start and End when each name shows them. */
  protected readonly tableColumns = computed(() =>
    this.rows().every((row) => row.dated)
      ? this.columns().filter((c) => c.key !== 'date' && c.key !== 'ends')
      : this.columns(),
  );
  protected readonly rows = computed(() => {
    let rows: Row[];
    switch (this.section()) {
      case 'Offerings':
        rows = this.offeringRows();
        break;
      case 'Wallet':
        rows = this.activityRows();
        break;
      default:
        rows = this.purchaseRows();
    }
    return sortRows(rows, this.sort());
  });

  protected walletName(w: EsppWallet): string {
    const company = this.equity.ledger().securities.find((s) => s.id === w.security_id)?.name;
    const portfolio = this.portfolios.active().find((p) => p.id === w.portfolio_id)?.name;
    return [company, portfolio, w.currency].filter(Boolean).join(' · ');
  }

  protected changeWallet(id: string): void {
    this.walletId.set(id);
    this.offeringFilter.set('');
    this.statementBalance.set('');
  }

  protected add(table: EsppTable): void {
    const wallet = this.wallet();
    const portfolio = this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
    const company = this.equity.ledger().securities.find((s) => s.id === wallet?.security_id);
    this.draft.set(
      esppDraft(table, {
        portfolio_id: portfolio,
        security_id: this.company(),
        wallet_id: wallet?.id ?? '',
        offering_id:
          this.offeringFilter() || (this.offerings().length === 1 ? this.offerings()[0].id : ''),
        currency: table === 'espp_wallets' ? 'INR' : (company?.currency ?? 'USD'),
        mode: 'pooled',
        tracked_from: this.today,
        posted_on: this.today,
        purchased_on: this.today,
        funded_on: this.today,
        kind: 'deduction',
      }),
    );
  }

  protected edit(table: EsppTable, entity: EsppEntity): void {
    this.draft.set(editEspp(table, entity));
  }

  private offeringRows(): Row[] {
    return this.offerings().map((o) => {
      const dated = namedByDates(o);
      const first = this.purchaseDate(o.id, o.first_purchase_on);
      const second = this.purchaseDate(o.id, o.second_purchase_on);
      return {
        id: o.id,
        label: o.label,
        subtitle: o.reference ?? undefined,
        dated,
        date: o.starts_on,
        ends: o.ends_on,
        first,
        second,
        value: null,
        currency: this.walletCurrency(),
        table: 'espp_offerings',
        entity: o,
        facts: [
          ...(dated ? [] : [info('Ends', formatDate(o.ends_on))]),
          ...[first, second].flatMap((purchase) =>
            purchase ? [{ ...purchase, label: purchase.label + ' purchase' }] : [],
          ),
        ],
        details: [],
      };
    });
  }

  /** A scheduled purchase date and whether the purchase has been recorded. */
  private purchaseDate(offeringId: string, date: string | null): EntryDetail | undefined {
    if (!date) return undefined;
    const recorded = this.purchases().some(
      (p) => p.offering_id === offeringId && (p.scheduled_on ?? p.purchased_on) === date,
    );
    let label = 'Expected';
    if (recorded) {
      label = 'Recorded';
    } else if (date < this.today) {
      label = 'Unconfirmed';
    }
    return info(label, formatDate(date));
  }

  private activityRows(): Row[] {
    const ledger = this.equity.ledger();
    return this.filteredActivity().flatMap((a) => {
      const purchase = a.kind === 'purchase' || a.kind === 'purchase_refund';
      const source = purchase ? ledger.purchases : ledger.entries;
      const entity = source.find((e) => e.id === a.id);
      if (!entity) return [];
      const offering = ledger.offerings.find((o) => o.id === a.offering_id)?.label;
      return [
        {
          id: `${a.id}-${a.kind}`,
          label: entryLabels[a.kind ?? ''] ?? 'Wallet entry',
          subtitle: [offering, a.reference].filter(Boolean).join(' · '),
          date: a.posted_on ?? '',
          value: a.amount,
          currency: this.walletCurrency(),
          table: purchase ? 'espp_purchases' : 'espp_wallet_entries',
          entity,
          balance: a.balance,
          facts:
            !this.offeringFilter() || this.wallet()?.mode === 'offering'
              ? [amount('Running balance', a.balance, this.walletCurrency())]
              : [],
          details: [],
        },
      ];
    });
  }

  private readonly filteredPurchases = computed(() =>
    this.purchases().filter(
      (p) => !this.offeringFilter() || p.offering_id === this.offeringFilter(),
    ),
  );
  protected readonly taxes = computed(() => {
    const total = taxSummary(this.filteredPurchases());
    return { ...total, units: units(total.units) };
  });
  private purchaseRows(): Row[] {
    return this.filteredPurchases().map((p) => {
      const lot = this.equity.esppLots().find((l) => l.id === p.id);
      const calc = purchaseReconciliation(p, this.walletCurrency());
      return {
        id: p.id,
        label: this.offerings().find((o) => o.id === p.offering_id)?.label ?? 'Purchase',
        subtitle: p.delivered_on
          ? `Delivered ${formatDate(p.delivered_on)}`
          : 'Awaiting share delivery',
        date: p.purchased_on,
        value: calc.brokerCost,
        currency: currency(p.currency),
        table: 'espp_purchases',
        entity: p,
        bought: p.quantity,
        held: lot?.held_units ?? 0,
        current: p.delivered_on ? (lot?.value_inr ?? null) : null,
        facts: [],
        details: [
          ...grouped('Shares and tax', [
            column(info('Shares bought', units(p.quantity))),
            info('Tax method', p.tax_units ? 'Sell to cover' : 'Salary deduction'),
            info('Shares sold for tax', units(p.tax_units ?? 0)),
            info(
              p.delivered_on ? 'Net shares received' : 'Net shares pending',
              units(p.quantity - (p.tax_units ?? 0)),
            ),
            ...(purchaseTax(p) === null
              ? [info('Tax deducted', 'Unavailable')]
              : [
                  amount(
                    p.tax_paid_inr === null ? 'Estimated tax' : 'Actual tax deducted',
                    purchaseTax(p),
                  ),
                ]),
            info('Other shares sold', units(lot?.sold_units ?? 0)),
            column(info('Shares held', units(lot?.held_units ?? 0))),
          ]),
          ...grouped('Cost and value', [
            amount('Price per share', p.price, currency(p.currency)),
            ...(p.fees ? [amount('Broker fees', p.fees, currency(p.currency))] : []),
            amount('Wallet debit', p.wallet_amount, this.walletCurrency()),
            ...(p.refund_amount !== null
              ? [amount('Linked refund', p.refund_amount, this.walletCurrency())]
              : []),
            ...(calc.impliedFundingFx !== null
              ? [info('Implied funding INR per USD', formatUnits(calc.impliedFundingFx, 2))]
              : []),
            amount('Original cash cost', lot?.cost_inr ?? null),
            ...(p.delivered_on
              ? [
                  amount('Cost of shares held', lot?.held_basis_inr ?? null),
                  column(amount('Current value', lot?.value_inr ?? null)),
                ]
              : []),
          ]),
          ...grouped('Payroll', [
            ...(p.reported_gain_inr !== null
              ? [amount('Payroll-reported gain', p.reported_gain_inr)]
              : []),
            ...(p.payroll_fmv !== null
              ? [amount('Payroll FMV per share', p.payroll_fmv, currency(p.currency))]
              : []),
            ...(p.payroll_fx !== null
              ? [info('Payroll INR per USD', formatUnits(p.payroll_fx, 6))]
              : []),
            ...(p.payroll_fx_on ? [info('Payroll FX date', formatDate(p.payroll_fx_on))] : []),
            ...(p.payroll_cost_inr !== null
              ? [amount('Purchase cost deducted by payroll', p.payroll_cost_inr)]
              : []),
            ...(calc.calculatedGain !== null
              ? [amount('Calculated gain', calc.calculatedGain)]
              : []),
            ...(calc.difference !== null
              ? [amount('Difference from payroll', calc.difference)]
              : []),
            ...(calc.estimatedFmv !== null
              ? [
                  amount('Estimated FMV per share', calc.estimatedFmv, currency(p.currency)),
                  info(
                    'Estimate uses',
                    p.payroll_cost_inr !== null
                      ? 'Entered payroll cost'
                      : 'Broker share cost at payroll FX',
                  ),
                ]
              : []),
            ...(p.tax_basis_inr !== null ? [amount('Reported tax basis', p.tax_basis_inr)] : []),
          ]),
        ],
      };
    });
  }

  /** The table shows some of these figures as columns; phone cards list them all. */
  protected readonly panelDetails = (row: Row) => row.details.filter((d) => !d.column);
  protected readonly hasDetails = (row: Row) => this.panelDetails(row).length > 0;
  protected readonly detailName = (row: Row) => row.label + ', ' + formatDate(row.date);
  protected readonly date = formatDate;
}
