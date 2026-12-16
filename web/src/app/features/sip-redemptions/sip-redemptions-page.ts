import { MobileFilters, mobileFilter } from '../../shared/ui/mobile-filters';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { fyLabel, localIsoDate } from '../../core/calc/common';
import {
  CashFlowView,
  CashFlowYear,
  MfCashFlowPeriod,
  cashFlowBreakdown,
  cashFlowFolios,
  cashFlowPeriodKey,
  cashFlowPeriods,
  cashFlowTotals,
  reportTransactions,
} from '../../core/calc/mf-cash-flows';
import { MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CardTemplate, CellTemplate, DataTable } from '../../shared/ui/data-table';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';

@Component({
  selector: 'app-sip-redemptions-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MobileFilters,
    CardTemplate,
    CellTemplate,
    DataTable,
    DialogModule,
    EmptyState,
    ErrorState,
    FormsModule,
    ListSkeleton,
    MoneyPipe,
    NgTemplateOutlet,
    PlColorDirective,
    SelectModule,
    SelectButtonModule,
    TabsModule,
  ],
  templateUrl: './sip-redemptions-page.html',
  styleUrl: './sip-redemptions-page.scss',
})
export class SipRedemptionsPage {
  protected readonly mobileFilters = computed(() => [
    mobileFilter('Year type', this.yearTypes, this.yearType(), (v) => this.yearType.set(v)),
    mobileFilter(
      'Year',
      (draft) => {
        const type = draft['Year type'] === 'calendar' ? 'calendar' : 'financial';
        return this.yearOptions(type).map((o) => ({ ...o, value: type + ':' + o.value }));
      },
      this.yearType() + ':' + this.monthlyYear(),
      (v) => this.chooseMonthlyYear(Number(v.split(':')[1])),
      (draft) => {
        const type = draft['Year type'] === 'calendar' ? 'calendar' : 'financial';
        return type + ':' + this.selectedYears()[type];
      },
    ),
  ]);

  protected readonly ledger = inject(MfTransactionsService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  private readonly document = inject(DOCUMENT);
  private periodTrigger: HTMLElement | null = null;
  private readonly today = localIsoDate();

  protected readonly tabs = [
    { value: 'monthly', label: 'Monthly' },
    { value: 'calendar', label: 'Calendar year' },
    { value: 'financial', label: 'Financial year' },
  ] as const;
  protected readonly exits = [
    {
      label: 'Redeemed',
      plLabel: 'Redemption P&L',
      proceeds: 'redeemed',
      cost: 'redemptionCost',
      pl: 'redemptionPl',
      count: 'redemptionCount',
    },
    {
      label: 'Switched out',
      plLabel: 'Switch-out P&L',
      proceeds: 'switchedOut',
      cost: 'switchOutCost',
      pl: 'switchOutPl',
      count: 'switchOutCount',
    },
  ] as const;
  private readonly figures = [
    { key: 'sip', header: 'SIP invested', type: 'money', sortable: false },
    ...this.exits.map(
      (exit) =>
        ({ key: exit.proceeds, header: exit.label, type: 'money', sortable: false }) as const,
    ),
    ...this.exits.map(
      (exit) => ({ key: exit.pl, header: exit.plLabel, type: 'pl', sortable: false }) as const,
    ),
  ] as const;
  protected readonly columns = [
    { key: 'label', header: 'Period', type: 'custom', footerType: 'text' },
    ...this.figures,
  ] as const;
  protected readonly folioColumns = [
    { key: 'name', header: 'Fund and folio', type: 'custom', footerType: 'text' },
    ...this.figures,
  ] as const;

  protected readonly view = signal<CashFlowView>('monthly');
  protected readonly yearTypes: { value: CashFlowYear; label: string }[] = [
    { value: 'financial', label: 'Financial year' },
    { value: 'calendar', label: 'Calendar year' },
  ];
  protected readonly yearType = signal<CashFlowYear>('financial');
  private readonly selectedYears = signal<Partial<Record<CashFlowYear, number>>>({});
  private readonly currentYear = computed(() =>
    Number(cashFlowPeriodKey(this.today, this.yearType())),
  );
  protected readonly selectedPeriod = signal<MfCashFlowPeriod | null>(null);
  protected readonly rows = computed(() =>
    reportTransactions(this.ledger.transactions(), this.portfolios.scopeIds(), this.today),
  );
  protected readonly years = computed(() => this.yearOptions(this.yearType()));
  private yearOptions(type: CashFlowYear) {
    return [
      ...new Set([
        Number(cashFlowPeriodKey(this.today, type)),
        ...this.rows().map((row) => Number(cashFlowPeriodKey(row.transaction_date, type))),
      ]),
    ]
      .sort((a, b) => b - a)
      .map((value) => ({
        value,
        label: type === 'financial' ? fyLabel(value) : String(value),
      }));
  }
  protected readonly monthlyYear = computed(() => {
    const selected = this.selectedYears()[this.yearType()];
    return this.years().find((year) => year.value === selected)?.value ?? this.currentYear();
  });
  protected readonly monthlyTotalLabel = computed(() =>
    this.yearType() === 'financial' ? 'Financial year total' : 'Calendar year total',
  );
  protected readonly periods = computed(() =>
    cashFlowPeriods(this.rows(), this.view(), this.monthlyYear(), this.today, this.yearType()),
  );
  protected readonly totals = computed(() =>
    cashFlowTotals(
      this.view() === 'monthly'
        ? this.rows().filter(
            (row) =>
              cashFlowPeriodKey(row.transaction_date, this.yearType()) ===
              String(this.monthlyYear()),
          )
        : this.rows(),
    ),
  );
  protected readonly breakdown = computed(() => {
    const period = this.selectedPeriod();
    if (!period) return [];
    const rows = this.rows().filter(
      (row) => cashFlowPeriodKey(row.transaction_date, this.view()) === period.key,
    );
    const byPortfolio = cashFlowBreakdown(rows);
    return this.portfolios.active().flatMap((portfolio) => {
      const transactions = byPortfolio.get(portfolio.id);
      if (!transactions) return [];
      return [
        {
          id: portfolio.id,
          name: portfolio.name,
          totals: cashFlowTotals(transactions),
          folios: cashFlowFolios(transactions),
        },
      ];
    });
  });

  protected chooseView(value: string | number | undefined): void {
    if (value === 'monthly' || value === 'calendar' || value === 'financial') this.view.set(value);
  }

  protected chooseMonthlyYear(year: number): void {
    this.selectedYears.update((years) => ({ ...years, [this.yearType()]: year }));
  }

  protected openPeriod(period: MfCashFlowPeriod): void {
    this.periodTrigger = this.document.getElementById('sip-period-' + period.key);
    this.selectedPeriod.set(period);
  }

  protected focusPeriodClose(): void {
    this.document
      .querySelector<HTMLButtonElement>('.sip-period-dialog .p-dialog-close-button')
      ?.focus({ preventScroll: true });
  }

  protected restoreFocus(): void {
    this.periodTrigger?.focus({ preventScroll: true });
    this.periodTrigger = null;
  }

  protected retry(): void {
    if (this.ledger.error()) void this.ledger.load();
    if (this.portfolios.error()) void this.portfolios.load();
  }
}
