import { ActionMenu } from '../../shared/ui/action-menu';
import { ListFilters, ListFilter, listFilter } from '../../shared/ui/list-filters';
import { NgTemplateOutlet } from '@angular/common';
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
import { Currency } from '../../shared/format/money';
import { formatDate, formatUnits, parseDecimal } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { EmptyState } from '../../shared/ui/empty-state';
import { InlineFigures } from '../../shared/ui/inline-figures';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { EsppEditor } from './espp-editor';
import { EsppDraft, EsppEntity, EsppTable, editEspp, entryLabels, esppDraft } from './espp-form';

export type EsppSection = 'Offerings' | 'Wallet' | 'Purchases';

interface Detail {
  label: string;
  text?: string;
  value?: number | null;
  currency?: Currency;
  digits?: number;
}
const info = (label: string, text: string): Detail => ({ label, text });
const amount = (
  label: string,
  value: number | null,
  currency: Currency = 'INR',
  digits = 2,
): Detail => ({ label, value, currency, digits });
const currency = (value: string | undefined): Currency => (value === 'USD' ? 'USD' : 'INR');
const units = (value: number | null) => formatUnits(value, 6);
interface Row {
  id: string;
  label: string;
  subtitle?: string;
  date: string;
  value: number | null;
  currency: Currency;
  table: EsppTable;
  entity: EsppEntity;
  details: Detail[];
}

@Component({
  selector: 'app-espp-panel',
  imports: [
    InlineFigures,
    ActionMenu,
    ListFilters,
    FormsModule,

    InputTextModule,
    DataTable,
    CellTemplate,
    CardTemplate,
    DateInput,
    MoneyPipe,
    NgTemplateOutlet,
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
      ? []
      : [
          {
            key: 'value',
            header: this.section() === 'Wallet' ? 'Amount' : 'Broker cost',
            type: 'custom',
            sortable: true,
            alignEnd: true,
          } as const,
        ]),
    { key: 'details', header: 'Details', type: 'custom' },
  ]);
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
    return this.offerings().map((o) => ({
      id: o.id,
      label: o.label,
      date: o.starts_on,
      value: null,
      currency: this.walletCurrency(),
      table: 'espp_offerings',
      entity: o,
      details: [
        info('Ends', formatDate(o.ends_on)),
        ...[o.first_purchase_on, o.second_purchase_on].flatMap((date) => {
          if (!date) return [];
          const recorded = this.purchases().some(
            (p) => p.offering_id === o.id && (p.scheduled_on ?? p.purchased_on) === date,
          );
          let label = 'Expected purchase';
          if (recorded) {
            label = 'Recorded purchase';
          } else if (date < this.today) {
            label = 'Awaiting confirmation';
          }
          return [info(label, formatDate(date))];
        }),
        ...(o.reference ? [info('Reference', o.reference)] : []),
      ],
    }));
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
          subtitle: offering,
          date: a.posted_on ?? '',
          value: a.amount,
          currency: this.walletCurrency(),
          table: purchase ? 'espp_purchases' : 'espp_wallet_entries',
          entity,
          details: [
            ...(!this.offeringFilter() || this.wallet()?.mode === 'offering'
              ? [amount('Running balance', a.balance, this.walletCurrency())]
              : []),
            ...(a.reference ? [info('Reference', a.reference)] : []),
          ],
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
        details: [
          info('Shares bought', units(p.quantity)),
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
          info('Other shares sold', units(lot?.sold_units ?? 0)),
          info('Shares held', units(lot?.held_units ?? 0)),
          ...(p.delivered_on
            ? [
                amount('Cost of shares held', lot?.held_basis_inr ?? null),
                amount('Current value', lot?.value_inr ?? null),
              ]
            : []),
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
          ...(calc.calculatedGain !== null ? [amount('Calculated gain', calc.calculatedGain)] : []),
          ...(calc.difference !== null ? [amount('Difference from payroll', calc.difference)] : []),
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
        ],
      };
    });
  }

  protected readonly date = formatDate;
}
