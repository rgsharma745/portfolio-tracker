import { PortfolioSummaryCard } from './portfolio-summary-card';
import { HistoryRange } from '../../core/calc/history';
import {
  employeeMoves,
  employeeChange,
  rankMoves,
  groupNames,
  groupFor,
} from '../../core/calc/dashboard';
import { formatDate } from '../../shared/format/number';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { localIsoDate } from '../../core/calc/common';
import { cardDues } from '../../core/calc/cards';
import { fdValue } from '../../core/calc/fd';
import { mfTotals, navQuotes, valueMfHolding } from '../../core/calc/mf';
import { npsTotals, valueNpsHolding } from '../../core/calc/nps';
import { pfBalance } from '../../core/calc/pf';
import { ppfBalance } from '../../core/calc/ppf';
import { equityValue } from '../../core/calc/equity';
import { esppValues } from '../../core/calc/espp';
import { savingsTotal } from '../../core/calc/savings';
import { Market, stockTotals, valueStockHolding } from '../../core/calc/stocks';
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
import { Sort, sortRows } from '../../shared/format/sort';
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
  HistorySeries,
  PortfolioSummaryRow,
  allocation,
  historySeries,
  withInvested,
  withNpsInvested,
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

/** Overview: headline totals, allocation, history and a per-portfolio summary. */
@Component({
  selector: 'app-overview-page',
  imports: [
    NgTemplateOutlet,
    FormsModule,
    RouterLink,
    SelectModule,
    SelectButtonModule,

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
    PortfolioSummaryCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overview-page.html',
  styleUrl: './overview-page.scss',
})
export class OverviewPage {
  protected readonly date = formatDate;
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
  protected readonly ranges: HistoryRange[] = ['1M', '3M', '6M', '1Y', 'All'];
  protected readonly series = signal<HistorySeries>('netWorth');
  protected readonly seriesOptions = [
    { label: 'Net worth', value: 'netWorth' },
    { label: 'Mutual Funds', value: 'mf' },
    { label: 'Indian Stocks', value: 'indiaStocks' },
    { label: 'US Stocks', value: 'usStocks' },
    { label: 'All Stocks', value: 'stocks' },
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
    netWorth: 'Net worth',
    mf: 'Mutual Funds',
    indiaStocks: 'Indian Stocks',
    usStocks: 'US Stocks',
    stocks: 'All Stocks',
    foreignWallet: 'US Stock Wallet',
    equity: 'RSU/ESOP',
    espp: 'ESPP',
    esppWallet: 'ESPP Wallet',
    pf: 'PF Balance',
    ppf: 'PPF Balance',
    nps: 'NPS Value',
    fd: 'FD Value',
  };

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
  private readonly employeeRows = computed(() =>
    employeeMoves(
      this.equity.lots(),
      this.equity.esppLots(),
      this.equity.lotSecurities(),
      this.holdings.priceQuotes(),
      this.today,
    ),
  );
  private readonly scopedEmployees = computed(() =>
    this.employeeRows().filter((r) => this.ids().includes(r.portfolio)),
  );
  protected readonly missingEmployeeChange = computed(() =>
    this.scopedEmployees().some((r) => r.dayChange === null),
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
          path: '/stocks/india',
          value: this.indiaStocks().value,
          dayChange: this.indiaStocks().dayChange,
        },
        {
          label: 'US Stocks',
          path: '/stocks/us',
          value: this.usStocks().value,
          dayChange: this.usStocks().dayChange,
        },
        {
          label: 'RSU/ESOP',
          path: '/rsu-esop',
          dayChange: employeeChange(this.employeeRows(), this.ids(), 'RSU/ESOP'),
          value:
            this.grantTotal().unpriced && !this.grantTotal().priced
              ? null
              : this.grantTotal().value,
        },
        {
          label: 'ESPP',
          path: '/espp',
          dayChange: employeeChange(this.employeeRows(), this.ids(), 'ESPP'),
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
      title: 'Savings and retirement',
      rows: [
        {
          label: 'US Stock Wallet',
          path: '/stocks/us',
          queryParams: { view: 'wallet' },
          value: this.foreignCash().inr,
          warning: this.foreignCash().inr === null || this.foreignCash().negative,
        },
        { label: 'Savings', path: '/savings', value: this.savings() },
        { label: 'PF', path: '/pf', value: this.pfTotal() },
        { label: 'PPF', path: '/ppf', value: this.ppfTotal() },
        { label: 'Fixed Deposits', path: '/fd', value: this.fdTotal() },
      ],
    },
  ]);
  protected readonly trackedBalance = computed(
    () =>
      this.balanceGroups().reduce(
        (assets, group) => assets + group.rows.reduce((total, row) => total + (row.value ?? 0), 0),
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

  protected readonly modes = ['Asset types', 'Holdings'];
  protected readonly mode = signal('Asset types');
  protected readonly expanded = signal(false);
  protected readonly moves = computed(() => {
    const h = this.holdings,
      ids = this.ids(),
      navs = navQuotes(this.nps.navs());
    const rows = [
      ...this.scopedEmployees(),
      ...h
        .mf()
        .filter((r) => ids.includes(r.portfolio_id) && r.units > 0)
        .map((r) => ({
          type: 'Mutual Funds',
          key: r.scheme_code,
          label: r.scheme_name,
          ...valueMfHolding(r, h.navQuotes(), this.today),
        })),
      ...h
        .stocks()
        .filter((r) => ids.includes(r.portfolio_id))
        .map((r) => ({
          type: r.market === 'US' ? 'US Stocks' : 'Indian Stocks',
          key: r.symbol,
          label: r.symbol,
          ...valueStockHolding(r, h.priceQuotes(), h.usdInr(), this.today).inr,
        })),
      ...this.nps
        .holdings()
        .filter((r) => ids.includes(r.portfolio_id))
        .map((r) => {
          const v = valueNpsHolding(r, navs, this.today);
          return {
            type: 'NPS',
            key: r.scheme_code,
            label: r.scheme_name,
            ...v,
            priceDate: v.navDate,
          };
        }),
    ];
    return rankMoves(rows, this.mode() === 'Holdings');
  });
  protected readonly categories = [
    { label: 'All assets', value: '' },
    ...groupNames.map((label) => ({ label, value: label })),
  ];
  protected selectSlice(event: MouseEvent) {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const x = event.clientX - rect.left - rect.width / 2,
      y = event.clientY - rect.top - rect.height / 2;
    if (Math.hypot(x, y) < rect.width * 0.38) {
      this.group.set('');
      return;
    }
    let pct = ((Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1) * 100;
    const match = this.allocation().find((r) => (pct -= r.share) < 0);
    this.group.set(match && match.label !== this.group() ? match.label : '');
  }
  protected readonly group = signal('');
  protected readonly assets = computed(() =>
    this.balanceGroups()
      .flatMap((g) => g.rows)
      .map((r) => ({ ...r, category: groupFor(r.label) })),
  );
  protected readonly allocation = computed(() =>
    allocation(
      groupNames.map((label) => ({
        key: label,
        label,
        value: this.assets()
          .filter((r) => r.category === label)
          .reduce((n, r) => n + Math.max(0, r.value ?? 0), 0),
      })),
    ),
  );
  protected readonly total = computed(() => this.allocation().reduce((n, r) => n + r.value, 0));
  protected readonly sort = signal<Sort>({ key: 'value', order: -1 });
  /** Assets at ₹0 are named below the table instead of taking a row each. */
  protected readonly emptyAssets = computed(() => {
    const assets = this.assets().filter((r) => !this.group() || r.category === this.group());
    const empty = assets.filter((r) => r.value === 0 && !r.warning);
    return empty.length < assets.length ? empty.map((r) => r.label) : [];
  });
  protected readonly rows = computed(() =>
    sortRows(
      this.assets()
        .filter((r) => !this.emptyAssets().includes(r.label))
        .filter((r) => !this.group() || r.category === this.group())
        .map((r) => ({
          ...r,
          share: this.total() ? (100 * Math.max(0, r.value ?? 0)) / this.total() : 0,
        })),
      this.sort(),
    ),
  );
  protected readonly columns: Column<BalanceRow>[] = [
    { key: 'label', header: 'Asset' },
    { key: 'category', header: 'Category' },
    { key: 'value', header: 'Current', type: 'money' },
    { key: 'dayChange', header: '1 Day Change', type: 'pl' },
    { key: 'share', header: 'Share', alignEnd: true },
  ];
  protected readonly router = inject(Router);
  protected open(row: BalanceRow) {
    void this.router.navigate([row.path], { queryParams: row.queryParams });
  }
  protected color(label: string) {
    return 'var(--app-series-' + (groupNames.indexOf(label) + 1) + ')';
  }
  protected readonly ring = computed(() => {
    let start = 0;
    return (
      'conic-gradient(' +
      this.allocation()
        .map((r) => {
          const from = start;
          start += r.share;
          return this.color(r.label) + ' ' + from + '% ' + start + '%';
        })
        .join(',') +
      ')'
    );
  });
  protected readonly selected = computed(() =>
    this.allocation().find((r) => r.label === this.group()),
  );
  protected readonly delta = computed(() => {
    const pts = this.history(),
      first = pts[0],
      last = pts.at(-1);
    if (!first || !last || pts.length < 2) return null;
    const change = last.value - first.value;
    return {
      change,
      percent: first.value > 0 ? (change * 100) / first.value : null,
      date: last.date,
    };
  });
  protected readonly history = computed(() => {
    const snapshots = this.snapshots.snapshots(),
      ids = this.ids(),
      series = this.series();
    const points = historySeries(snapshots, ids, this.range(), this.today, series);
    if (series === 'nps') {
      return withNpsInvested(points, snapshots, this.nps.contributions(), ids);
    }
    return withInvested(points, snapshots, ids, series);
  });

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
      dayChange: employeeChange(this.employeeRows(), ids) ?? 0,
      count: grants.count + espp.count,
      priced: grants.priced + espp.priced,
      unpriced: grants.unpriced + espp.unpriced,
      value: grants.value + espp.value,
      basis: grants.basis + espp.basis,
      comparableValue: grants.value + espp.comparableValue,
    };
  }
}
