import { CsvImportFields } from '../../shared/ui/csv-import-fields';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { HoldingWarning } from '../../shared/ui/holding-warning';
import { dayChangePercent, inPortfolios, localIsoDate } from '../../core/calc/common';
import { syncDifferences } from '../../core/calc/indmoney';
import { StockReturns, stockKey, stockReturns } from '../../core/calc/stock-trades';
import { Market } from '../../core/calc/stocks';
import { HoldingsService, StockHolding, StockImportRow } from '../../core/data/holdings.service';
import { ConnectionsService } from '../../core/data/connections.service';
import { KiteService } from '../../core/data/kite.service';
import { lastSync } from '../../core/data/last-sync';
import { PortfolioService } from '../../core/data/portfolio.service';
import { StockTradesService } from '../../core/data/stock-trades.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
import { Currency, formatMoney, formatPercent } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { PlFilter, Sort, filterByPl, matchesSearch, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { editFromLink } from '../../shared/ui/edit-from-link';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import {
  IMPORT_CHECK_COLUMN,
  IMPORT_STATUS_COLUMN,
  ImportCheck,
  ImportPick,
  importPicks,
  isPicked,
} from '../../shared/ui/import-check';
import { QuickSelect, QuickSelectOption } from '../../shared/ui/quick-select';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { ListToolbar } from '../../shared/ui/list-toolbar';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { StatCard } from '../../shared/ui/stat-card';
import { SyncedChip } from '../../shared/ui/synced-chip';
import { StockForm, emptyStockForm, stockFormFrom, validateStockForm } from './stock-form';
import { ForeignHoldingEditor } from './foreign-holding-editor';
import { ForeignLedgerPanel } from './foreign-ledger';
import { IndmoneySync } from './indmoney-sync';
import { StockCard } from './stock-card';
import { StockTradesPanel } from './stock-trades-panel';
import { kiteToImportRows } from './kite-holdings';
import { parseIndianStockCsv } from './stock-import';
import {
  INDIA_CSV_COLUMNS,
  STOCK_CSV_COLUMNS,
  StockRow,
  buildStockRows,
  companyLine,
  stockRowTotals,
  withReturns,
} from './stock-rows';

type UsSource = 'indmoney' | 'trades';
type StocksView = 'holdings' | 'wallet' | 'trades';

function isSynced({ holding }: StockRow): boolean {
  return holding.synced === true;
}

/** Stocks: India and US tabs, USD or INR for US, totals, list, add/edit/delete, CSV. */
@Component({
  selector: 'app-stocks-page',
  imports: [
    DatePipe,
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    ButtonModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    TabsModule,
    HoldingWarning,
    CardTemplate,
    CellTemplate,
    DataTable,
    FooterTemplate,
    EditDialog,
    EmptyState,
    ErrorState,
    StockCard,
    StockTradesPanel,
    CsvImportFields,
    ImportCheck,
    QuickSelect,
    ForeignLedgerPanel,
    ForeignHoldingEditor,
    IndmoneySync,
    ListSkeleton,
    ListToolbar,
    MoneyPipe,
    PlColorDirective,
    StatCard,
    SyncedChip,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stocks-page.html',
  styleUrl: './stocks-page.scss',
})
export class StocksPage implements OnInit {
  protected readonly holdings = inject(HoldingsService);
  protected readonly portfolios = inject(PortfolioService);
  private readonly kite = inject(KiteService);
  private readonly connections = inject(ConnectionsService);
  private readonly trades = inject(StockTradesService);
  protected readonly bp = inject(BreakpointService);
  private readonly foreignEditor = viewChild.required(ForeignHoldingEditor);
  private readonly indmoneySync = viewChild(IndmoneySync);
  private readonly today = localIsoDate();

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly query = this.route.snapshot.queryParamMap;
  /** Indian stocks (/stocks/india) or US stocks (/stocks/us), from the route. */
  protected readonly market = signal<Market>(
    this.route.snapshot.data['market'] === 'US' ? 'US' : 'IN',
  ).asReadonly();
  protected readonly views: { label: string; value: StocksView }[] = [
    { label: 'Holdings', value: 'holdings' },
    ...(this.market() === 'US' ? [{ label: 'Wallet', value: 'wallet' } as const] : []),
    { label: 'Trades', value: 'trades' },
  ];
  /** The open tab, kept in the address (`?view=trades`) so a reload or link opens it. */
  protected readonly view = signal<StocksView>(this.toView(this.query.get('view')) ?? 'holdings');
  protected readonly currencies = [
    { label: 'USD', symbol: '$', value: 'USD' },
    { label: 'INR', symbol: '₹', value: 'INR' },
  ];
  protected readonly usSources: { label: string; value: UsSource }[] = [
    { label: 'INDmoney', value: 'indmoney' },
    { label: 'From trades', value: 'trades' },
  ];
  protected readonly usSource = signal<UsSource>('indmoney');
  /** The saved INDmoney syncs in scope. With none, there is only one view of the holdings. */
  private readonly usSyncs = computed(() => {
    if (this.market() !== 'US') return [];
    const ids = new Set(this.portfolios.scopeIds());
    return this.holdings.usSyncs().filter(({ portfolio_id }) => ids.has(portfolio_id));
  });
  /** When the oldest of them was read, or null when nothing was synced. */
  protected readonly usSyncedAt = computed(
    () =>
      this.usSyncs()
        .map(({ synced_at }) => synced_at)
        .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
  );
  private readonly fromTrades = computed(
    () => this.usSyncedAt() !== null && this.usSource() === 'trades',
  );
  /** The stocks of the chosen view. */
  private readonly stocks = computed(() =>
    this.fromTrades() ? this.holdings.stocksFromTrades() : this.holdings.stocks(),
  );
  /** Names the stocks whose shares differ between the two views, or null when none do. */
  protected readonly usDifferences = computed(() => {
    const ids = new Set(this.usSyncs().map(({ portfolio_id }) => portfolio_id));
    const inSync = (h: StockHolding) => h.market === 'US' && ids.has(h.portfolio_id);
    const symbols = syncDifferences(
      this.holdings.stocks().filter(inSync),
      this.holdings.stocksFromTrades().filter(inSync),
    );
    if (!symbols.length) return null;
    return `Shares differ between INDmoney and your trades: ${symbols.join(', ')}. Sync again, or import the latest trades CSV.`;
  });
  /** US tab: show values in INR instead of USD. */
  protected readonly inInr = signal(false);
  protected readonly search = signal('');
  protected readonly plFilter = signal<PlFilter>('all');
  protected readonly sort = signal<Sort>({ key: 'value', order: -1 });
  protected readonly sortOptions = [
    { label: 'Value', value: 'value' },
    { label: 'Invested', value: 'invested' },
    { label: 'Symbol', value: 'name' },
    { label: 'P&L', value: 'pl' },
    { label: 'P&L %', value: 'plPercent' },
    ...(this.market() === 'IN' ? [{ label: 'XIRR', value: 'xirr' }] : []),
    { label: '1 Day Change', value: 'dayChange' },
  ];

  protected readonly dialog = new DialogForm<StockForm>('Stock holding');
  protected readonly csvDialog = new DialogForm<{
    portfolioId: string | null;
    rows: StockImportRow[];
  }>('Stock holdings import');
  protected readonly readingCsv = signal(false);
  protected readonly csvFileError = signal('');
  protected readonly csvDeleteIds = signal<string[]>([]);
  protected readonly missingPicks: readonly QuickSelectOption<'keep' | 'delete'>[] = [
    { value: 'keep', label: 'Keep all' },
    { value: 'delete', label: 'Delete all' },
  ];
  /** Symbols unticked in the preview; every row starts ticked. */
  protected readonly csvUnticked = signal<string[]>([]);
  /** The preview came from Sync from Kite, not from a CSV file. */
  protected readonly fromKite = signal(false);
  protected readonly kiteDialog = new DialogForm<{ portfolioId: string | null }>('Kite sync');
  /**
   * When the latest Kite sync into the selected portfolio happened; null for All, US stocks, or
   * when it was never synced. Only the time is shown: the portfolio is already the selected one.
   */
  protected readonly kiteSyncedAt = computed(() => {
    if (this.market() !== 'IN') return null;
    return lastSync(this.kite.lastSyncs(), this.portfolios.scope())?.at ?? null;
  });
  /** Under Invested on US stocks: the buy commission. */
  protected readonly investedNote = computed(() => {
    if (this.market() !== 'US') return '';
    const commission = this.totals().commission;
    return commission === null
      ? ''
      : 'Buy commission ' + this.money(commission, this.currency(), 2);
  });
  /** Portfolios with a Zerodha account in Settings › Connections. */
  protected readonly kiteOptions = this.connections.kitePortfolios;
  /** The sync in the Holdings actions menu, or '' when there is none. */
  protected readonly syncLabel = computed(() => {
    if (this.market() === 'US') return this.portfolioOptions().length ? 'Sync from INDmoney' : '';
    return this.kiteOptions().length ? 'Sync from Kite' : '';
  });
  /** The portfolio in the Sync from Kite dialog; a single choice needs no picking. */
  protected readonly kitePortfolio = computed(() => {
    const options = this.kiteOptions();
    const picked = this.kiteDialog.form().portfolioId;
    if (options.length === 1) return options[0].value;
    return options.find(({ value }) => value === picked)?.value ?? null;
  });
  /** When that portfolio was last synced, for the dialog. */
  protected readonly kitePortfolioSyncedAt = computed(
    () => lastSync(this.kite.lastSyncs(), this.kitePortfolio())?.at ?? null,
  );
  protected readonly csvActions = [
    { label: 'Keep', value: false },
    { label: 'Delete', value: true },
  ];
  /** Status needs a portfolio to compare with. */
  protected readonly csvColumns = computed<Column<StockImportRow>[]>(() => [
    IMPORT_CHECK_COLUMN,
    { key: 'symbol', header: 'Instrument', type: 'custom' },
    { key: 'quantity', header: 'Qty.', type: 'units', sortable: false },
    { key: 'avg_price', header: 'Avg. cost', type: 'custom', alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'custom', alignEnd: true },
    ...(this.csvDialog.form().portfolioId ? [IMPORT_STATUS_COLUMN] : []),
  ]);
  protected readonly units = formatUnits;
  private readonly csvPortfolioStocks = computed(() =>
    this.holdings
      .stocks()
      .filter((h) => h.portfolio_id === this.csvDialog.form().portfolioId && h.market === 'IN'),
  );
  protected readonly csvExistingSymbols = computed(
    () => new Set(this.csvPortfolioStocks().map((h) => h.symbol)),
  );
  protected readonly csvPicks = computed(() => {
    const existing = this.csvExistingSymbols();
    const rows = this.csvDialog.form().rows ?? [];
    return importPicks(
      rows.map((row) => existing.has(row.symbol)),
      'Held',
    );
  });
  /** The ticked rows. */
  private readonly csvImportRows = computed(() => {
    const unticked = new Set(this.csvUnticked());
    return (this.csvDialog.form().rows ?? []).filter((row) => !unticked.has(row.symbol));
  });
  protected readonly csvStatus = computed(() => {
    const count = this.csvImportRows().length;
    const left = this.csvDialog.form().rows.length - count;
    const ready = `${count} ${count === 1 ? 'holding' : 'holdings'} ready to import.`;
    return left ? `${ready} ${left} not ticked.` : ready;
  });
  protected readonly csvMissing = computed(() => {
    const rows = this.csvDialog.form().rows;
    if (!rows?.length) return [];
    const symbols = new Set(rows.map((row) => row.symbol));
    return this.csvPortfolioStocks().filter((h) => !symbols.has(h.symbol));
  });

  /** The currency totals and rows are shown in. */
  protected readonly currency = computed<Currency>(() =>
    this.market() === 'US' && !this.inInr() ? 'USD' : 'INR',
  );
  protected readonly walletLoaded = computed(() => {
    const { inr, usd } = this.holdings.foreignDeposited(this.portfolios.scopeIds());
    return this.inInr() ? inr : usd;
  });
  protected readonly walletBalance = computed(() => {
    const ids = this.portfolios.scopeIds();
    const { inr, usd } = this.fromTrades()
      ? this.holdings.foreignLedgerCash(ids)
      : this.holdings.foreignCash(ids);
    return this.inInr() ? inr : usd;
  });
  private readonly portfolioNames = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  protected readonly showPortfolio = computed(() => this.portfolios.scope() === null);
  protected readonly noRate = computed(
    () => this.market() === 'US' && this.holdings.usdInr() === null,
  );

  private readonly inScope = computed(() => {
    const ids = new Set(this.portfolios.scopeIds());
    return this.stocks().filter((h) => ids.has(h.portfolio_id));
  });
  protected readonly hasAny = computed(() =>
    this.inScope().some((stock) => stock.market === this.market()),
  );

  /** Trades of Indian stocks in scope; none until they load, or if they cannot. */
  private readonly scopeTrades = computed(() =>
    this.market() === 'IN' ? inPortfolios(this.trades.entries(), this.portfolios.scopeIds()) : [],
  );
  protected readonly hasTrades = computed(() => this.scopeTrades().length > 0);
  private readonly heldRows = computed(() => this.rowsIn(this.portfolios.scopeIds()));
  private readonly returns = computed<StockReturns>(() =>
    stockReturns(
      this.scopeTrades(),
      this.heldRows().map(({ holding, value }) => ({ ...holding, value })),
      this.today,
    ),
  );
  protected readonly rows = computed(() => withReturns(this.heldRows(), this.returns()));
  protected readonly stocksXirr = computed(() => this.returns().xirr);
  protected readonly xirrTone = computed(() => {
    const rate = this.stocksXirr();
    if (rate === null) return null;
    return rate >= 0 ? 'up' : 'down';
  });
  /** Under XIRR: the stocks it does not cover. */
  protected readonly xirrNote = computed(() => {
    if (!this.hasTrades()) return '';
    const count = this.returns().leftOut;
    return count ? `${count} ${count === 1 ? 'stock' : 'stocks'} left out` : '';
  });
  /** Stocks the trades say are still held but the holdings do not have, or null. */
  protected readonly notHeld = computed(() => {
    const held = new Set(this.heldRows().map(({ holding }) => stockKey(holding)));
    const symbols = this.scopeTrades()
      .filter((trade) => {
        const key = stockKey(trade);
        return !held.has(key) && this.returns().stocks.get(key)?.matches === false;
      })
      .map(({ symbol }) => symbol);
    if (!symbols.length) return null;
    const names = [...new Set(symbols)].sort((a, b) => a.localeCompare(b)).join(', ');
    return `Trades do not add up to zero for stocks that are not in your holdings: ${names}.`;
  });
  protected readonly totals = computed(() => stockRowTotals(this.rows()));
  protected readonly dailyPercent = computed(() =>
    dayChangePercent(this.totals().value, this.totals().dayChange),
  );
  protected readonly estimatedInrCost = computed(
    () =>
      this.market() === 'US' &&
      this.inInr() &&
      !this.noRate() &&
      this.rows().some(
        ({ holding }) => !this.holdings.foreignFundingRates().has(holding.portfolio_id),
      ),
  );
  protected readonly hasUnratedDividends = computed(
    () =>
      this.market() === 'US' &&
      this.inInr() &&
      this.rows().some(({ holding }) =>
        this.holdings.unratedDividendPortfolios().has(holding.portfolio_id),
      ),
  );
  protected readonly visible = computed(() =>
    sortRows(
      filterByPl(
        this.rows().filter((r) => matchesSearch(this.search(), r.symbol, r.companyName)),
        this.plFilter(),
      ),
      this.sort(),
    ),
  );
  protected readonly footer = computed(() => stockRowTotals(this.visible()));

  /** Synced rows change only with the next sync, so they do not open an editor. */
  protected readonly hasSyncedRows = computed(() => this.rows().some(isSynced));
  protected readonly isSynced = isSynced;
  /** INDmoney does not send buy commissions. */
  private readonly showCommission = computed(
    () =>
      this.market() === 'US' &&
      (!this.hasSyncedRows() || this.rows().some(({ commission }) => commission !== null)),
  );

  private readonly rowCurrency = (row: StockRow) => row.currency;
  protected readonly columns = computed<Column<StockRow>[]>(() => [
    { key: 'name', header: 'Symbol', type: 'custom', sortable: true },
    { key: 'value', header: 'Value', type: 'custom', sortable: true, alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'money', currency: this.rowCurrency },
    ...(this.showCommission()
      ? [
          {
            key: 'commission',
            header: 'Buy commission',
            type: 'custom',
            alignEnd: true,
            sortable: true,
          } as const,
        ]
      : []),
    { key: 'pl', header: 'P&L', type: 'pl', currency: this.rowCurrency },
    { key: 'plPercent', header: 'P&L %', type: 'percent' },
    ...(this.market() === 'IN'
      ? [{ key: 'xirr', header: 'XIRR', type: 'custom', sortable: true, alignEnd: true } as const]
      : []),
    { key: 'dayChange', header: '1 Day Change', type: 'pl', currency: this.rowCurrency },
    { key: 'dayChangePercent', header: '1 Day %', type: 'percent', sortable: false },
    ...(this.currency() === 'USD'
      ? [{ key: 'valueInr', header: 'Value (INR)', type: 'money', sortable: false } as const]
      : []),
    { key: 'quantity', header: 'Quantity', type: 'units', sortable: false },
    { key: 'avgPrice', header: 'Avg. price', type: 'custom', alignEnd: true },
    { key: 'price', header: 'Latest price', type: 'custom', alignEnd: true },
    ...(this.showPortfolio()
      ? [{ key: 'portfolio', header: 'Portfolio', type: 'text', sortable: false } as const]
      : []),
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ]);

  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected money(
    value: number | null,
    currency: Currency = this.currency(),
    digits?: number,
  ): string {
    return formatMoney(value, currency, digits === undefined ? {} : { digits });
  }

  protected signed(value: number | null, currency: Currency): string {
    return formatMoney(value, currency, { sign: true });
  }

  protected readonly companyLine = companyLine;

  protected date(value: string): string {
    return formatDate(value);
  }

  protected xirr(value: number | null): string {
    return value === null ? '—' : formatPercent(value * 100);
  }

  /** The quote and share warnings of a row, or null when there are none. */
  protected warning(row: StockRow): string | null {
    return [this.quoteWarning(row), row.shareWarning].filter(Boolean).join(' ') || null;
  }

  protected warningLabel(row: StockRow): string {
    return row.shareWarning ? 'Shares differ' : 'Quote warning';
  }

  private quoteWarning(row: StockRow): string | null {
    if (row.price === null) return 'No price available.';
    return row.stale ? `Price from ${formatDate(row.priceDate)}: older than 4 days.` : null;
  }

  private rowsIn(portfolioIds: readonly string[]): StockRow[] {
    return buildStockRows(this.stocks(), {
      prices: this.holdings.priceQuotes(),
      usdInr: this.holdings.usdInr(),
      portfolioNames: this.portfolioNames(),
      portfolioIds,
      today: this.today,
      market: this.market(),
      inInr: this.currency() === 'INR',
      fundingRates:
        this.market() === 'US' && this.inInr() ? this.holdings.foreignFundingRates() : undefined,
    });
  }

  protected add(): void {
    const portfolio = this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
    this.dialog.show(emptyStockForm(portfolio, 'IN'));
  }

  protected edit(row: StockRow): void {
    if (isSynced(row)) return;
    if (row.holding.market === 'US' && !this.holdings.legacyUs().some(({ id }) => id === row.id)) {
      this.foreignEditor().show(row);
    } else {
      this.dialog.show(stockFormFrom(row.holding), row.id);
    }
  }

  protected save(): void {
    void this.dialog.submit(validateStockForm, (value, id) =>
      this.holdings.saveStock(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.holdings.remove('stock_holdings', id));
  }

  constructor() {
    if (this.market() === 'IN') this.trades.use();
    editFromLink((id) => {
      // The row may belong to a portfolio outside the selected one.
      const row = this.rowsIn(this.portfolios.active().map((p) => p.id)).find((r) => r.id === id);
      return row ? () => this.edit(row) : null;
    });
  }

  ngOnInit(): void {
    const handoff = this.kite.takeHandoff();
    if (handoff) {
      this.showKitePreview(handoff.portfolioId, kiteToImportRows(handoff.holdings));
    } else if (this.query.get('sync') === 'kite') {
      this.openKiteSync();
    }
    if (this.query.has('sync')) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { sync: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  protected openCsvImport(): void {
    this.csvFileError.set('');
    this.resetCsvChoices();
    this.fromKite.set(false);
    this.csvDialog.show({ portfolioId: this.defaultImportPortfolio(), rows: [] });
  }

  private defaultImportPortfolio(): string | null {
    const active = this.portfolios.active();
    return this.portfolios.scope() ?? (active.length === 1 ? active[0].id : null);
  }

  protected selectView(value: string | number | undefined): void {
    const view = this.toView(value);
    if (!view || view === this.view()) return;
    this.view.set(view);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === 'holdings' ? null : view },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private toView(value: unknown): StocksView | null {
    return this.views.find((v) => v.value === value)?.value ?? null;
  }

  protected openSync(): void {
    if (this.market() === 'US') this.indmoneySync()?.open();
    else this.openKiteSync();
  }

  protected openKiteSync(): void {
    this.kiteDialog.show({ portfolioId: null });
  }

  protected closeKiteSync(): void {
    if (!this.kiteDialog.busy()) this.kiteDialog.close();
  }

  protected selectKitePortfolio(portfolioId: string): void {
    this.kiteDialog.set('portfolioId', portfolioId);
    this.kiteDialog.error.set(null);
  }

  protected async startKiteSync(): Promise<void> {
    if (this.kiteDialog.busy()) return;
    const portfolioId = this.kitePortfolio();
    if (!portfolioId) {
      this.kiteDialog.error.set('Choose a portfolio.');
      return;
    }
    this.kiteDialog.busy.set(true);
    this.kiteDialog.error.set(null);
    const error = await this.kite.startLogin(portfolioId);
    // On success the page is leaving for Zerodha; keep the dialog busy until it does.
    if (error) {
      this.kiteDialog.error.set(error);
      this.kiteDialog.busy.set(false);
    }
  }

  private showKitePreview(portfolioId: string, result: ReturnType<typeof kiteToImportRows>): void {
    this.csvFileError.set('');
    this.resetCsvChoices();
    this.fromKite.set(true);
    this.csvDialog.show({ portfolioId, rows: result.rows });
    if (result.error) this.csvDialog.error.set(result.error);
  }

  protected closeCsvImport(): void {
    if (!this.csvDialog.busy() && !this.readingCsv()) this.csvDialog.close();
  }

  protected selectCsvPortfolio(id: string): void {
    this.csvDialog.set('portfolioId', id);
    this.csvDialog.error.set(null);
    this.resetCsvChoices();
  }

  private resetCsvChoices(): void {
    this.csvDeleteIds.set([]);
    this.csvUnticked.set([]);
  }

  protected chooseCsvRow(symbol: string, include: boolean): void {
    this.csvUnticked.update((symbols) =>
      include ? symbols.filter((item) => item !== symbol) : [...symbols, symbol],
    );
    this.csvDialog.error.set(null);
  }

  protected chooseCsvRows(pick: ImportPick): void {
    const existing = this.csvExistingSymbols();
    const symbols = this.csvDialog.form().rows.map((row) => row.symbol);
    this.csvUnticked.set(symbols.filter((symbol) => !isPicked(pick, existing.has(symbol))));
    this.csvDialog.error.set(null);
  }

  protected chooseMissing(action: 'keep' | 'delete'): void {
    this.csvDeleteIds.set(action === 'delete' ? this.csvMissing().map((row) => row.id) : []);
  }

  protected markCsvDeletion(id: string, remove: boolean): void {
    this.csvDeleteIds.update((ids) => (remove ? [...ids, id] : ids.filter((item) => item !== id)));
  }

  protected csvAverage(value: number): string {
    const decimals = value.toString().split('.')[1]?.length ?? 0;
    return this.money(value, 'INR', Math.max(2, decimals));
  }

  protected async readCsv(file: File | undefined): Promise<void> {
    this.csvDialog.set('rows', []);
    this.resetCsvChoices();
    this.csvDialog.error.set(null);
    this.csvFileError.set('');
    if (!file) return;
    if (file.size > 1024 * 1024) {
      this.csvFileError.set('Choose a CSV file smaller than 1 MB.');
      return;
    }
    this.readingCsv.set(true);
    try {
      const body = await file.text();
      this.csvDialog.set('rows', parseIndianStockCsv(body));
    } catch (error) {
      this.csvFileError.set(
        error instanceof Error ? error.message : 'Could not read the CSV file.',
      );
    } finally {
      this.readingCsv.set(false);
    }
  }

  protected async importCsv(): Promise<void> {
    if (this.csvDialog.busy() || this.readingCsv()) return;
    const { portfolioId, rows: fileRows } = this.csvDialog.form();
    const portfolio = this.portfolios.active().find((p) => p.id === portfolioId);
    if (!portfolio || !fileRows.length) {
      let message = 'Choose a valid holdings CSV.';
      if (!portfolio && this.fromKite())
        message = 'This portfolio is no longer active. Activate it in Settings, then sync again.';
      else if (!portfolio) message = 'Choose a portfolio.';
      else if (this.fromKite()) message = 'There are no holdings to import. Sync from Kite again.';
      this.csvDialog.error.set(message);
      return;
    }
    const rows = this.csvImportRows();
    if (!rows.length) {
      this.csvDialog.error.set('Tick at least one holding to import.');
      return;
    }
    const left = fileRows.length - rows.length;
    const deleteIds = this.csvMissing()
      .filter((holding) => this.csvDeleteIds().includes(holding.id))
      .map((holding) => holding.id);
    let summary = 'Stock holdings imported';
    await this.csvDialog.run(
      () => summary,
      async () => {
        const { error, deleted } = await this.holdings.importIndianStocks(
          portfolio.id,
          rows,
          deleteIds,
        );
        if (!error) {
          this.search.set('');
          this.plFilter.set('all');
          const holdingLabel = rows.length === 1 ? 'holding' : 'holdings';
          const from = this.fromKite() ? ' from Kite' : '';
          let status = `Imported ${rows.length} ${holdingLabel}${from} into ${portfolio.name}.`;
          if (left) status += ` Left out ${left}.`;
          if (deleted) {
            const deletedLabel = deleted === 1 ? 'holding' : 'holdings';
            status += ` Deleted ${deleted} ${deletedLabel}.`;
          }
          summary = status;
          if (this.fromKite()) {
            await this.kite.recordSync({
              at: new Date().toISOString(),
              portfolioId: portfolio.id,
              holdings: rows.length,
              deleted,
            });
          }
        }
        return error;
      },
    );
  }

  protected exportCsv(): void {
    const columns = this.market() === 'US' ? STOCK_CSV_COLUMNS : INDIA_CSV_COLUMNS;
    downloadText(
      `stocks-${this.market().toLowerCase()}-${this.today}.csv`,
      toCsv(columns, this.visible()),
      'text/csv;charset=utf-8',
    );
  }
}
