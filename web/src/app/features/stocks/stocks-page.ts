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
import { dayChangePercent, localIsoDate } from '../../core/calc/common';
import { Market } from '../../core/calc/stocks';
import { HoldingsService, IndianStockImportRow } from '../../core/data/holdings.service';
import { KiteAccountOption, KiteService } from '../../core/data/kite.service';
import { lastSyncedAt } from '../../core/data/last-sync';
import { PortfolioService } from '../../core/data/portfolio.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
import { Currency, formatMoney } from '../../shared/format/money';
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
import { StockCard } from './stock-card';
import { kiteToImportRows } from './kite-holdings';
import { parseIndianStockCsv } from './stock-import';
import {
  STOCK_CSV_COLUMNS,
  StockRow,
  buildStockRows,
  companyLine,
  stockRowTotals,
} from './stock-rows';

/** Stocks: India and US tabs, USD or INR for US, totals, list, add/edit/delete, CSV. */
type UsView = 'holdings' | 'wallet' | 'trades';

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
    CsvImportFields,
    ImportCheck,
    QuickSelect,
    ForeignLedgerPanel,
    ForeignHoldingEditor,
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
  protected readonly kite = inject(KiteService);
  protected readonly bp = inject(BreakpointService);
  private readonly foreignEditor = viewChild.required(ForeignHoldingEditor);
  private readonly today = localIsoDate();

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly query = this.route.snapshot.queryParamMap;
  /** Indian stocks (/stocks/india) or US stocks (/stocks/us), from the route. */
  protected readonly market = signal<Market>(
    this.route.snapshot.data['market'] === 'US' ? 'US' : 'IN',
  ).asReadonly();
  protected readonly usViews: { label: string; value: UsView }[] = [
    { label: 'Holdings', value: 'holdings' },
    { label: 'Wallet', value: 'wallet' },
    { label: 'Trades', value: 'trades' },
  ];
  /** The US stocks tab, kept in the address (`?view=wallet`) so a reload or link opens it. */
  protected readonly usView = signal<UsView>(this.toUsView(this.query.get('view')) ?? 'holdings');
  protected readonly currencies = [
    { label: 'USD', symbol: '$', value: 'USD' },
    { label: 'INR', symbol: '₹', value: 'INR' },
  ];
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
    { label: '1 Day Change', value: 'dayChange' },
  ];

  protected readonly dialog = new DialogForm<StockForm>('Stock holding');
  protected readonly csvDialog = new DialogForm<{
    portfolioId: string | null;
    rows: IndianStockImportRow[];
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
  /** The Zerodha account the preview came from; null for a CSV file. */
  protected readonly kiteSource = signal<KiteAccountOption | null>(null);
  protected readonly kiteDialog = new DialogForm<{
    account: string | null;
    portfolioId: string | null;
  }>('Kite sync');
  /**
   * When the latest Kite sync into the selected portfolio happened; null for All, US stocks, or
   * when it was never synced. Only the time is shown: the portfolio is already the selected one.
   */
  protected readonly kiteSyncedAt = computed(() => {
    if (this.market() !== 'IN') return null;
    return lastSyncedAt(this.kite.lastSyncs(), this.portfolios.scope());
  });
  /** Under Invested on US stocks: the buy commission. */
  protected readonly investedNote = computed(() => {
    if (this.market() !== 'US') return '';
    const commission = this.totals().commission;
    return commission === null
      ? ''
      : 'Buy commission ' + this.money(commission, this.currency(), 2);
  });
  /** Each configured account's last sync, for the Sync from Kite dialog. */
  private readonly kiteSyncs = computed(() => {
    const syncs = this.kite.lastSyncs();
    return this.kite.accounts().flatMap((account) => {
      const sync = syncs[account.id];
      if (!sync) return [];
      const portfolio = this.portfolioNames().get(sync.portfolioId) ?? 'a removed portfolio';
      return [{ id: account.id, label: account.label, at: sync.at, portfolio }];
    });
  });
  /** The selected account's last sync, for the Sync from Kite dialog. */
  protected readonly selectedKiteSync = computed(() => {
    const account = this.kiteDialog.form().account;
    return this.kiteSyncs().find((sync) => sync.id === account) ?? null;
  });
  protected readonly kiteOptions = computed(() =>
    this.kite.accounts().map((a) => ({ label: a.label, value: a.id })),
  );
  protected readonly csvActions = [
    { label: 'Keep', value: false },
    { label: 'Delete', value: true },
  ];
  /** Status needs a portfolio to compare with. */
  protected readonly csvColumns = computed<Column<IndianStockImportRow>[]>(() => [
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
    const { inr, usd } = this.holdings.foreignCash(this.portfolios.scopeIds());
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
    return this.holdings.stocks().filter((h) => ids.has(h.portfolio_id));
  });
  protected readonly hasAny = computed(() =>
    this.inScope().some((stock) => stock.market === this.market()),
  );

  protected readonly rows = computed(() => this.rowsIn(this.portfolios.scopeIds()));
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

  private readonly rowCurrency = (row: StockRow) => row.currency;
  protected readonly columns = computed<Column<StockRow>[]>(() => [
    { key: 'name', header: 'Symbol', type: 'custom', sortable: true },
    { key: 'value', header: 'Value', type: 'custom', sortable: true, alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'money', currency: this.rowCurrency },
    ...(this.market() === 'US'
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

  protected quoteWarning(row: StockRow): string | null {
    if (row.price === null) return 'No price available.';
    return row.stale ? `Price from ${formatDate(row.priceDate)}: older than 4 days.` : null;
  }

  private rowsIn(portfolioIds: readonly string[]): StockRow[] {
    return buildStockRows(
      this.holdings.stocks(),
      this.holdings.priceQuotes(),
      this.holdings.usdInr(),
      this.portfolioNames(),
      portfolioIds,
      this.today,
      this.market(),
      this.currency() === 'INR',
      this.market() === 'US' && this.inInr() ? this.holdings.foreignFundingRates() : undefined,
    );
  }

  protected add(): void {
    const portfolio = this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
    this.dialog.show(emptyStockForm(portfolio, 'IN'));
  }

  protected edit(row: StockRow): void {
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
    editFromLink((id) => {
      // The row may belong to a portfolio outside the selected one.
      const row = this.rowsIn(this.portfolios.active().map((p) => p.id)).find((r) => r.id === id);
      return row ? () => this.edit(row) : null;
    });
  }

  ngOnInit(): void {
    const handoff = this.kite.takeHandoff();
    if (handoff) {
      this.showKitePreview(
        handoff.account,
        handoff.portfolioId,
        kiteToImportRows(handoff.holdings),
      );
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
    this.kiteSource.set(null);
    this.csvDialog.show({ portfolioId: this.defaultImportPortfolio(), rows: [] });
  }

  private defaultImportPortfolio(): string | null {
    const active = this.portfolios.active();
    return this.portfolios.scope() ?? (active.length === 1 ? active[0].id : null);
  }

  protected selectUsView(value: string | number | undefined): void {
    const view = this.toUsView(value);
    if (!view || view === this.usView()) return;
    this.usView.set(view);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { view: view === 'holdings' ? null : view },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private toUsView(value: unknown): UsView | null {
    return this.usViews.find((v) => v.value === value)?.value ?? null;
  }

  protected openKiteSync(): void {
    const accounts = this.kite.accounts();
    const account = accounts.length === 1 ? accounts[0].id : null;
    this.kiteDialog.show({ account, portfolioId: this.kitePortfolioFor(account) });
  }

  protected closeKiteSync(): void {
    if (!this.kiteDialog.busy()) this.kiteDialog.close();
  }

  protected selectKiteAccount(account: string): void {
    this.kiteDialog.form.set({ account, portfolioId: this.kitePortfolioFor(account) });
    this.kiteDialog.error.set(null);
  }

  protected selectKitePortfolio(portfolioId: string): void {
    this.kiteDialog.set('portfolioId', portfolioId);
    this.kiteDialog.error.set(null);
  }

  /**
   * The portfolio chosen in the page's portfolio switcher, like Import CSV. With All, the one
   * last synced from this account if still active, else the only active portfolio.
   */
  private kitePortfolioFor(account: string | null): string | null {
    const scope = this.portfolios.scope();
    if (scope !== null) return scope;
    const remembered = account ? this.kite.rememberedPortfolio(account) : null;
    return this.portfolios.active().some((p) => p.id === remembered)
      ? remembered
      : this.defaultImportPortfolio();
  }

  protected async startKiteSync(): Promise<void> {
    if (this.kiteDialog.busy()) return;
    const { account, portfolioId } = this.kiteDialog.form();
    const portfolio = this.portfolios.active().find((p) => p.id === portfolioId);
    if (!account || !portfolio) {
      this.kiteDialog.error.set(account ? 'Choose a portfolio.' : 'Choose a Zerodha account.');
      return;
    }
    this.kiteDialog.busy.set(true);
    this.kiteDialog.error.set(null);
    const error = await this.kite.startLogin(account, portfolio.id);
    // On success the page is leaving for Zerodha; keep the dialog busy until it does.
    if (error) {
      this.kiteDialog.error.set(error);
      this.kiteDialog.busy.set(false);
    }
  }

  private showKitePreview(
    account: KiteAccountOption,
    portfolioId: string,
    result: ReturnType<typeof kiteToImportRows>,
  ): void {
    const active = this.portfolios.active().some((p) => p.id === portfolioId);
    this.csvFileError.set('');
    this.resetCsvChoices();
    this.kiteSource.set(account);
    this.csvDialog.show({ portfolioId: active ? portfolioId : null, rows: result.rows });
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
      if (!portfolio) message = 'Choose a portfolio.';
      else if (this.kiteSource())
        message = 'There are no holdings to import. Sync from Kite again.';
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
          const source = this.kiteSource();
          const from = source ? ` from Kite (${source.label})` : '';
          let status = `Imported ${rows.length} ${holdingLabel}${from} into ${portfolio.name}.`;
          if (left) status += ` Left out ${left}.`;
          if (deleted) {
            const deletedLabel = deleted === 1 ? 'holding' : 'holdings';
            status += ` Deleted ${deleted} ${deletedLabel}.`;
          }
          summary = status;
          if (source) {
            await this.kite.recordSync(source.id, {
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
    const columns =
      this.market() === 'US'
        ? STOCK_CSV_COLUMNS
        : STOCK_CSV_COLUMNS.filter(({ header }) => header !== 'Buy commission');
    downloadText(
      `stocks-${this.market().toLowerCase()}-${this.today}.csv`,
      toCsv(columns, this.visible()),
      'text/csv;charset=utf-8',
    );
  }
}
