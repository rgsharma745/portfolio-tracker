import { ActionMenu } from '../../shared/ui/action-menu';
import { MobileFilters, mobileFilter } from '../../shared/ui/mobile-filters';
import { NgTemplateOutlet } from '@angular/common';
import { ColumnFilter } from '../../shared/ui/column-filter';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { TagModule } from '@openng/optimus-ui/tag';
import { fyLabel, fyStart, localIsoDate } from '../../core/calc/common';
import {
  DividendMarket,
  DividendSymbolRow,
  DividendYearRow,
  dividendMarket,
  dividendTotals,
  dividendsByFinancialYear,
  dividendsBySymbol,
} from '../../core/calc/dividends';
import { Dividend, DividendsService } from '../../core/data/dividends.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatDate } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FilterTemplate,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { StatCard } from '../../shared/ui/stat-card';
import { SuggestInput } from '../../shared/ui/suggest-input';
import {
  DividendForm,
  dividendFormFrom,
  emptyDividendForm,
  inrAtRate,
  SYMBOL_MAX,
  normalizeSymbol,
  validateDividendForm,
} from './dividend-form';

export interface DividendRow {
  id: string;
  dividend: Dividend;
  /** `YYYY-MM-DD`, also the default sort key. */
  date: string;
  dateLabel: string;
  symbol: string;
  market: DividendMarket;
  portfolio: string;
  fy: number;
  inr: number;
  usd: number | null;
}

export type DividendTab = 'years' | 'stocks' | 'entries';
/** A financial year's start, or every year. */
export type DividendYearFilter = number | 'all';

/**
 * Dividends received, in three tabs: totals per financial year, per stock, and the entries.
 * The year filter (all years by default) applies to the stock and entry tabs.
 */
@Component({
  selector: 'app-dividends-page',
  imports: [
    ActionMenu,
    FormsModule,
    NgTemplateOutlet,
    ColumnFilter,
    MobileFilters,
    FilterTemplate,
    ButtonModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    TabsModule,
    TagModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    FooterTemplate,
    DateInput,
    EditDialog,
    EmptyState,
    ErrorState,
    ListSkeleton,
    MoneyPipe,
    StatCard,
    SuggestInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dividends-page.html',
  styleUrl: './dividends-page.scss',
})
export class DividendsPage {
  protected readonly mobileFilters = computed(() => [
    mobileFilter('Market', this.marketFilters, this.selectedMarket(), (v) => this.chooseMarket(v)),
    mobileFilter('Financial year', this.fyOptions(), this.selectedFy(), (v) => this.chooseFy(v)),
    mobileFilter(
      'Stock',
      (draft) => {
        const symbols = new Set(
          this.rows()
            .filter(
              (r) =>
                (draft['Market'] === 'all' || r.market === draft['Market']) &&
                (draft['Financial year'] === 'all' || r.fy === draft['Financial year']),
            )
            .map((r) => r.symbol),
        );
        return [
          { value: '', label: 'All stocks' },
          ...[...symbols].sort().map((value) => ({ label: value, value })),
        ];
      },
      this.selectedStock(),
      (v) => this.chosenSymbol.set(v),
    ),
  ]);

  protected readonly dividends = inject(DividendsService);
  protected readonly portfolios = inject(PortfolioService);
  private readonly holdings = inject(HoldingsService);
  protected readonly bp = inject(BreakpointService);
  private readonly today = localIsoDate();
  protected readonly symbolMax = SYMBOL_MAX;

  protected readonly formatDate = formatDate;
  protected readonly dialog = new DialogForm<DividendForm>('Dividend');
  protected readonly tab = signal<DividendTab>('years');
  /** The year picked for the stock and entry tabs. */
  private readonly chosenFy = signal<DividendYearFilter>('all');
  protected readonly sort = signal<Sort>({ key: 'date', order: -1 });

  protected readonly showPortfolio = computed(() => this.portfolios.scopeIds().length > 1);
  private readonly names = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );

  protected readonly thisYearLabel = fyLabel(fyStart(this.today));
  protected readonly lastYearLabel = fyLabel(fyStart(this.today) - 1);
  protected readonly totals = computed(() =>
    dividendTotals(this.dividends.entries(), this.portfolios.scopeIds(), this.today),
  );

  protected readonly years = computed(() =>
    dividendsByFinancialYear(this.dividends.entries(), this.portfolios.scopeIds()),
  );
  protected readonly yearTotals = computed(() =>
    this.years().reduce(
      (t, y) => ({
        india: t.india + y.india,
        us: t.us + y.us,
        usd: t.usd + y.usd,
        total: t.total + y.total,
        count: t.count + y.count,
      }),
      { india: 0, us: 0, usd: 0, total: 0, count: 0 },
    ),
  );

  /** The picked year if it still has dividends in scope, else all years. */
  protected readonly selectedFy = computed<DividendYearFilter>(() => {
    const chosen = this.chosenFy();
    return this.years().some((y) => y.fyStart === chosen) ? chosen : 'all';
  });
  protected readonly selectedLabel = computed(() => {
    const fy = this.selectedFy();
    return fy === 'all' ? 'all years' : fyLabel(fy);
  });
  protected readonly fyOptions = computed<{ label: string; value: DividendYearFilter }[]>(() => [
    { label: 'All years', value: 'all' },
    ...this.years().map((y) => ({ label: y.label, value: y.fyStart })),
  ]);

  protected readonly selectedMarket = signal<DividendMarket | 'all'>('all');
  protected chooseMarket(market: DividendMarket | 'all'): void {
    this.selectedMarket.set(market);
    if (!this.selectedStock()) this.chosenSymbol.set('');
  }

  protected readonly symbols = computed(() => {
    const fy = this.selectedFy();
    const market = this.selectedMarket();
    return dividendsBySymbol(
      this.dividends.entries(),
      this.portfolios.scopeIds(),
      fy === 'all' ? null : fy,
    ).filter((row) => market === 'all' || row.market === market);
  });
  protected readonly symbolTotals = computed(() => {
    const totals = this.filteredSymbols().reduce(
      (sum, row) => ({
        inr: sum.inr + row.inr,
        usd: sum.usd + (row.usd ?? 0),
        count: sum.count + row.count,
      }),
      { inr: 0, usd: 0, count: 0 },
    );
    return { ...totals, usd: totals.usd || null };
  });

  protected readonly stockSort = signal<Sort>({ key: 'inr', order: -1 });
  protected readonly chosenSymbol = signal('');
  private readonly availableSymbols = computed(
    () => new Set(this.symbols().map((row) => row.symbol)),
  );
  protected readonly selectedStock = computed(() =>
    this.availableSymbols().has(this.chosenSymbol()) ? this.chosenSymbol() : '',
  );
  private readonly filteredSymbols = computed(() => {
    const symbol = this.selectedStock();
    return symbol ? this.symbols().filter((row) => row.symbol === symbol) : this.symbols();
  });
  protected readonly sortedSymbols = computed(() =>
    sortRows(this.filteredSymbols(), this.stockSort()),
  );
  protected readonly hasFilters = computed(
    () => this.selectedMarket() !== 'all' || this.selectedFy() !== 'all' || !!this.selectedStock(),
  );
  protected clearFilters(): void {
    this.chosenSymbol.set('');
    this.chooseFy('all');
    this.selectedMarket.set('all');
  }

  protected readonly stockOptions = computed(() => [
    { label: 'All stocks', value: '' },
    ...Array.from(this.availableSymbols(), (symbol) => ({ label: symbol, value: symbol })),
  ]);

  protected showStock(row: DividendSymbolRow): void {
    // A row represents one market even when the same ticker trades in both.
    if (this.rows().some((entry) => entry.symbol === row.symbol && entry.market !== row.market)) {
      this.selectedMarket.set(row.market);
    }
    this.chosenSymbol.set(row.symbol);
    this.tab.set('entries');
  }

  protected readonly rows = computed<DividendRow[]>(() => {
    const ids = new Set(this.portfolios.scopeIds());
    return this.dividends
      .entries()
      .filter((d) => ids.has(d.portfolio_id))
      .map((d) => ({
        id: d.id,
        dividend: d,
        date: d.paid_on,
        dateLabel: formatDate(d.paid_on),
        symbol: d.symbol,
        market: dividendMarket(d.market),
        portfolio: this.names().get(d.portfolio_id) ?? '',
        fy: fyStart(d.paid_on),
        inr: d.amount_inr,
        usd: d.amount_usd,
      }));
  });
  protected readonly visible = computed(() =>
    sortRows(
      this.rows().filter(
        (r) =>
          (this.selectedMarket() === 'all' || r.market === this.selectedMarket()) &&
          (this.selectedFy() === 'all' || r.fy === this.selectedFy()) &&
          (!this.selectedStock() || r.symbol === this.selectedStock()),
      ),
      this.sort(),
    ),
  );

  /** Symbols to suggest for the dialog's market: stock holdings, then past dividends. */
  protected readonly knownSymbols = computed(() => {
    const market = this.dialog.form().market;
    const fromHoldings = this.holdings
      .stocks()
      .filter((h) => dividendMarket(h.market) === market)
      .map((h) => normalizeSymbol(h.symbol));
    const fromDividends = this.dividends
      .entries()
      .filter((d) => dividendMarket(d.market) === market)
      .map((d) => d.symbol);
    return [...new Set([...fromHoldings, ...fromDividends])].sort((a, b) => a.localeCompare(b));
  });

  protected readonly yearSort = signal<Sort>({ key: 'fyStart', order: -1 });
  protected readonly sortedYears = computed(() => sortRows(this.years(), this.yearSort()));
  protected readonly yearColumns: Column<DividendYearRow>[] = [
    { key: 'fyStart', header: 'Financial year', type: 'custom', sortable: true },
    { key: 'india', header: 'India', type: 'money', sortable: true },
    { key: 'us', header: 'US', type: 'custom', sortable: true, alignEnd: true },
    { key: 'total', header: 'Total', type: 'money', sortable: true },
    { key: 'count', header: 'Entries', type: 'units', sortable: true },
  ];
  protected readonly symbolColumns: Column<DividendSymbolRow>[] = [
    { key: 'symbol', header: 'Symbol', type: 'custom', sortable: true },
    { key: 'market', header: 'Market', type: 'custom', sortable: true },
    { key: 'inr', header: 'Received', type: 'money', sortable: true },
    { key: 'usd', header: 'In USD', type: 'custom', sortable: true, alignEnd: true },
    { key: 'count', header: 'Entries', type: 'units', sortable: true },
    {
      key: 'lastPaid',
      header: 'Last received',
      cellClass: 'w-px',
      type: 'date',
      footerType: 'custom',
      sortable: true,
    },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];
  protected readonly columns: Column<DividendRow>[] = [
    { key: 'symbol', header: 'Symbol', type: 'custom', sortable: true },
    { key: 'market', header: 'Market', type: 'custom', sortable: true },
    { key: 'date', header: 'Date received', cellClass: 'w-px', type: 'custom', sortable: true },
    { key: 'inr', header: 'Received', type: 'money' },
    { key: 'usd', header: 'In USD', type: 'custom', sortable: true, alignEnd: true },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];

  protected readonly marketOptions: { label: string; value: DividendMarket }[] = [
    { label: 'India', value: 'IN' },
    { label: 'US', value: 'US' },
  ];
  protected readonly marketFilters = [
    { label: 'All markets', value: 'all' as const },
    ...this.marketOptions,
  ];
  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected readonly dialogTitle = computed(() =>
    this.dialog.isEdit() ? 'Edit dividend' : 'Add dividend',
  );
  /** "Counts for FY 2025–26" under the date. */
  protected readonly dateHint = computed(() => {
    const date = this.dialog.form().date;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `Counts for ${fyLabel(fyStart(date))}.` : '';
  });
  /** ₹ for the dollar amount at today's rate, offered as a starting point. */
  protected readonly inrHint = computed(() => {
    const form = this.dialog.form();
    return form.market === 'US' ? inrAtRate(form.amountUsd, this.holdings.usdInr()) : null;
  });

  private defaultPortfolio(): string {
    return this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
  }

  protected selectTab(value: string | number | undefined): void {
    if (value === 'years' || value === 'stocks') this.chosenSymbol.set('');
    if (value === 'years' || value === 'stocks' || value === 'entries') this.tab.set(value);
  }

  protected chooseFy(fy: DividendYearFilter): void {
    this.chosenFy.set(fy);
  }

  /** A year in the per-year table opens it by stock. */
  protected showYear(fy: number): void {
    this.chosenFy.set(fy);
    this.tab.set('stocks');
  }

  protected add(): void {
    this.dialog.show(emptyDividendForm(this.defaultPortfolio(), this.today));
  }

  protected edit(row: DividendRow): void {
    this.dialog.show(dividendFormFrom(row.dividend), row.id);
  }

  protected useInrHint(): void {
    const inr = this.inrHint();
    if (inr !== null) this.dialog.set('amountInr', String(inr));
  }

  protected save(): void {
    void this.dialog.submit(validateDividendForm, (value, id) =>
      this.dividends.save(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.dividends.remove(id));
  }
}
