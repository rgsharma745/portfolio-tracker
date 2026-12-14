import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { localIsoDate } from '../../core/calc/common';
import { cardDues } from '../../core/calc/cards';
import { fdValue } from '../../core/calc/fd';
import { mfTotals, navQuotes } from '../../core/calc/mf';
import { npsTotals } from '../../core/calc/nps';
import { pfBalance } from '../../core/calc/pf';
import { ppfBalance } from '../../core/calc/ppf';
import { equityValue } from '../../core/calc/equity';
import { esppValues } from '../../core/calc/espp';
import { savingsTotal } from '../../core/calc/savings';
import { Market, stockTotals } from '../../core/calc/stocks';
import { CardsService } from '../../core/data/cards.service';
import { EquityService } from '../../core/data/equity.service';
import { FdService } from '../../core/data/fd.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { NpsService } from '../../core/data/nps.service';
import { PfService } from '../../core/data/pf.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PpfService } from '../../core/data/ppf.service';
import { SnapshotsService } from '../../core/data/snapshots.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { AllocationBar } from '../../shared/ui/allocation-bar';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { ErrorState } from '../../shared/ui/error-state';
import { LineChart } from '../../shared/ui/line-chart';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe, PercentPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import {
  HistoryRange,
  HistorySeries,
  PortfolioSummaryRow,
  allocation,
  historySeries,
  summaryRow,
  totalRow,
} from './overview-calc';

interface BalanceRow {
  label: string;
  path: string;
  queryParams?: Record<string, string>;
  value: number | null;
  dayChange?: number;
  warning?: boolean;
}

const ALLOCATION_ORDER = [
  'mf',
  'stocks',
  'equity',
  'savings',
  'pf',
  'ppf',
  'nps',
  'fd',
  'esppWallet',
  'foreignWallet',
  'espp',
];

/** Overview: headline totals, allocation, history and a per-portfolio summary. */
@Component({
  selector: 'app-overview-page',
  imports: [
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    SelectModule,
    SelectButtonModule,
    AllocationBar,
    CardTemplate,
    CellTemplate,
    DataTable,
    ErrorState,
    LineChart,
    ListSkeleton,
    MoneyPipe,
    PercentPipe,
    PlColorDirective,
    FooterTemplate,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overview-page.html',
  styleUrl: './overview-page.scss',
})
export class OverviewPage {
  protected readonly holdings = inject(HoldingsService);
  protected readonly cards = inject(CardsService);
  protected readonly pf = inject(PfService);
  protected readonly ppf = inject(PpfService);
  protected readonly nps = inject(NpsService);
  protected readonly equity = inject(EquityService);
  protected readonly fd = inject(FdService);
  protected readonly snapshots = inject(SnapshotsService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  private readonly today = localIsoDate();

  protected readonly loaded = computed(
    () =>
      this.holdings.loaded() &&
      this.cards.loaded() &&
      this.pf.loaded() &&
      this.ppf.loaded() &&
      this.nps.loaded() &&
      this.fd.loaded() &&
      this.equity.lotsLoaded(),
  );
  protected readonly error = computed(
    () =>
      this.holdings.error() ??
      this.cards.error() ??
      this.pf.error() ??
      this.ppf.error() ??
      this.nps.error() ??
      this.fd.error() ??
      this.equity.lotsError(),
  );
  protected readonly range = signal<HistoryRange>('6M');
  protected readonly ranges: HistoryRange[] = ['1M', '6M', '1Y', 'All'];
  protected readonly series = signal<HistorySeries>('mf');
  protected readonly seriesOptions = [
    { label: 'Mutual Funds', value: 'mf' },
    { label: 'Stocks', value: 'stocks' },
    { label: 'US Stock Wallet', value: 'foreignWallet' },
    { label: 'RSU/ESOP', value: 'equity' },
    { label: 'ESPP', value: 'espp' },
    { label: 'ESPP Wallet', value: 'esppWallet' },
    { label: 'PF', value: 'pf' },
    { label: 'PPF', value: 'ppf' },
    { label: 'NPS', value: 'nps' },
    { label: 'FD', value: 'fd' },
  ];
  protected readonly historyTitles: Record<HistorySeries, string> = {
    mf: 'Mutual Funds',
    stocks: 'Stocks',
    foreignWallet: 'US Stock Wallet',
    equity: 'RSU/ESOP',
    espp: 'ESPP',
    esppWallet: 'ESPP Wallet',
    pf: 'PF Balance',
    ppf: 'PPF Balance',
    nps: 'NPS Value',
    fd: 'FD Value',
  };
  protected readonly allocationOrder = ALLOCATION_ORDER;

  private readonly ids = computed(() => this.portfolios.scopeIds());
  protected readonly mf = computed(() =>
    mfTotals(this.holdings.mf(), this.holdings.navQuotes(), this.ids(), this.today),
  );
  private stockMarketTotals(market?: Market) {
    return stockTotals(
      this.holdings.stocks(),
      this.holdings.priceQuotes(),
      this.holdings.usdInr(),
      this.ids(),
      this.today,
      { market },
    );
  }
  protected readonly stocks = computed(() => this.stockMarketTotals());
  private readonly indiaStocks = computed(() => this.stockMarketTotals('IN'));
  private readonly usStocks = computed(() => this.stockMarketTotals('US'));
  protected readonly espp = computed(() =>
    esppValues(this.equity.esppLots(), this.equity.walletValues(), this.ids()),
  );
  protected readonly grantTotal = computed(() => equityValue(this.equity.lots(), this.ids()));
  protected readonly equityTotal = computed(() => this.combinedEquity(this.ids()));
  protected readonly savings = computed(() => savingsTotal(this.holdings.savings(), this.ids()));
  protected readonly dues = computed(() => cardDues(this.cards.bills(), this.ids()));
  protected readonly pfTotal = computed(() => pfBalance(this.pf.entries(), this.ids()));
  protected readonly ppfTotal = computed(() => ppfBalance(this.ppf.entries(), this.ids()));
  protected readonly npsTotal = computed(() =>
    npsTotals(
      this.nps.holdings(),
      this.nps.contributions(),
      navQuotes(this.nps.navs()),
      this.ids(),
      this.today,
    ),
  );
  protected readonly fdTotal = computed(() => fdValue(this.fd.deposits(), this.ids(), this.today));
  protected readonly foreignCash = computed(() => this.holdings.foreignCash(this.ids()));
  protected readonly balanceGroups = computed<
    readonly { title: string; rows: readonly BalanceRow[] }[]
  >(() => [
    {
      title: 'Investments',
      rows: [
        {
          label: 'Mutual Funds',
          path: '/mutual-funds',
          value: this.mf().value,
          dayChange: this.mf().dayChange,
        },
        {
          label: 'Indian Stocks',
          path: '/stocks',
          value: this.indiaStocks().value,
          dayChange: this.indiaStocks().dayChange,
        },
        {
          label: 'US Stocks',
          path: '/stocks',
          queryParams: { market: 'US' },
          value: this.usStocks().value,
          dayChange: this.usStocks().dayChange,
        },
        {
          label: 'RSU/ESOP',
          path: '/rsu-esop',
          value:
            this.grantTotal().unpriced && !this.grantTotal().priced
              ? null
              : this.grantTotal().value,
        },
        {
          label: 'ESPP',
          path: '/espp',
          value: this.espp().value + this.espp().pending,
          warning: this.espp().unpriced + this.espp().pendingUnpriced > 0,
        },
        {
          label: 'ESPP Wallet',
          path: '/espp',
          value: this.espp().wallet,
          warning: this.espp().walletUnpriced > 0,
        },
        {
          label: 'NPS',
          path: '/nps',
          value: this.npsTotal().value,
          dayChange: this.npsTotal().dayChange,
        },
      ],
    },
    {
      title: 'Savings and dues',
      rows: [
        {
          label: 'US Stock Wallet',
          path: '/stocks',
          queryParams: { market: 'US', view: 'wallet' },
          value: this.foreignCash().inr,
          warning: this.foreignCash().inr === null || this.foreignCash().negative,
        },
        { label: 'Savings', path: '/savings', value: this.savings() },
        { label: 'PF', path: '/pf', value: this.pfTotal() },
        { label: 'PPF', path: '/ppf', value: this.ppfTotal() },
        { label: 'Fixed Deposits', path: '/fd', value: this.fdTotal() },
        { label: 'Card dues', path: '/cards', value: this.dues(), warning: this.dues() > 0 },
      ],
    },
  ]);
  protected readonly trackedBalance = computed(
    () =>
      this.balanceGroups().reduce(
        (assets, group) =>
          assets +
          group.rows.reduce(
            (total, row) => total + (row.path === '/cards' ? 0 : (row.value ?? 0)),
            0,
          ),
        0,
      ) - this.dues(),
  );
  protected readonly trackedDayChange = computed(
    () => this.familyTotal().dayChange + this.npsTotal().dayChange,
  );

  protected readonly unpriced = computed(
    () =>
      this.mf().unpriced +
      this.stocks().unpriced +
      this.npsTotal().unpriced +
      this.equityTotal().unpriced,
  );

  protected readonly allocation = computed(() =>
    allocation([
      { key: 'mf', label: 'Mutual Funds', value: this.mf().value },
      { key: 'stocks', label: 'Stocks', value: this.stocks().value },
      { key: 'foreignWallet', label: 'US Stock Wallet', value: this.foreignCash().inr ?? 0 },
      { key: 'equity', label: 'RSU/ESOP', value: this.grantTotal().value },
      { key: 'savings', label: 'Savings', value: this.savings() },
      { key: 'pf', label: 'PF', value: this.pfTotal() },
      { key: 'ppf', label: 'PPF', value: this.ppfTotal() },
      { key: 'nps', label: 'NPS', value: this.npsTotal().value },
      { key: 'fd', label: 'Fixed Deposits', value: this.fdTotal() },
      {
        key: 'espp',
        label: 'ESPP',
        value: this.espp().value + this.espp().pending,
      },
      { key: 'esppWallet', label: 'ESPP Wallet', value: this.espp().wallet },
    ]),
  );

  protected readonly history = computed(() =>
    historySeries(this.snapshots.snapshots(), this.ids(), this.range(), this.today, this.series()),
  );

  /** One row per portfolio in scope, and a family total when there are several. */
  protected readonly summaryRows = computed(() => {
    const h = this.holdings;
    return this.portfolios
      .active()
      .filter((p) => this.ids().includes(p.id))
      .map((p) =>
        summaryRow(
          p.id,
          p.name,
          mfTotals(h.mf(), h.navQuotes(), [p.id], this.today),
          stockTotals(h.stocks(), h.priceQuotes(), h.usdInr(), [p.id], this.today),
          this.combinedEquity([p.id]),
        ),
      );
  });
  protected readonly summaryFooter = computed(() => {
    const rows = this.summaryRows();
    if (rows.length < 2) return null;
    const { name, holdings, invested, value, pl, plPercent, dayChange } = totalRow(rows);
    return { name, holdings, invested, value, pl, plPercent, dayChange };
  });
  protected readonly familyTotal = computed(() => totalRow(this.summaryRows()));

  protected readonly summaryColumns: Column<PortfolioSummaryRow>[] = [
    { key: 'name', header: 'Portfolio', sortable: false },
    { key: 'holdings', header: 'Holdings', type: 'units', sortable: false },
    { key: 'invested', header: 'Invested', type: 'money', sortable: false },
    {
      key: 'value',
      header: 'Current',
      type: 'money',
      sortable: false,
      cellClass: 'summary-current-cell',
    },
    { key: 'pl', header: 'P&L', type: 'custom', sortable: false, alignEnd: true },
    { key: 'dayChange', header: '1 Day Change', type: 'pl', sortable: false },
  ];

  protected retry(): void {
    void this.holdings.load();
    void this.equity.loadLots();
    void this.cards.load();
    void this.pf.load();
    void this.ppf.load();
    void this.nps.load();
    void this.fd.load();
  }

  private combinedEquity(ids: readonly string[]) {
    const grants = equityValue(this.equity.lots(), ids);
    const espp = esppValues(this.equity.esppLots(), this.equity.walletValues(), ids);
    return {
      count: grants.count + espp.count,
      priced: grants.priced + espp.priced,
      unpriced: grants.unpriced + espp.unpriced,
      value: grants.value + espp.value,
      basis: grants.basis + espp.basis,
      comparableValue: grants.value + espp.comparableValue,
    };
  }
}
