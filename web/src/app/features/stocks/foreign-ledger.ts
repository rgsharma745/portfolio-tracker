import { ActionMenu } from '../../shared/ui/action-menu';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { TagModule } from '@openng/optimus-ui/tag';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { fyLabel, localIsoDate } from '../../core/calc/common';
import {
  ForeignEntry,
  ForeignEquityService,
  ForeignPreview,
} from '../../core/data/foreign-equity.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { RefreshService } from '../../core/data/refresh.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { CellTemplate, Column, DataTable, CardTemplate } from '../../shared/ui/data-table';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CsvImportFields } from '../../shared/ui/csv-import-fields';
import { DateInput } from '../../shared/ui/date-input';
import { EditDialog } from '../../shared/ui/edit-dialog';
import {
  IMPORT_CHECK_COLUMN,
  IMPORT_STATUS_COLUMN,
  ImportCheck,
  ImportChoices,
  ImportPick,
  choicesForPick,
  importPicks,
  withImportChoice,
} from '../../shared/ui/import-check';
import { QuickSelect } from '../../shared/ui/quick-select';
import { ErrorState } from '../../shared/ui/error-state';
import { ListFilter, ListFilters, listFilter } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { Sort } from '../../shared/format/sort';
import {
  LedgerFilter,
  NO_LEDGER_FILTER,
  filterLedgerRows,
  ledgerSymbols,
  ledgerYears,
  sortLedgerRows,
} from './foreign-ledger-list';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import {
  FOREIGN_FIELDS,
  FOREIGN_SIDES,
  ForeignFields,
  ForeignLedger,
  parseForeignCsv,
  validateForeignFields,
} from './foreign-import';
import {
  LedgerImportRow,
  NO_MATCHES,
  ledgerImportRequest,
  planLedgerImport,
  withPreview,
} from './foreign-import-plan';

type LedgerPreviewRow = LedgerImportRow & { fields: ForeignFields };

const VIEW_META: Record<
  ForeignLedger,
  { itemName: string; importLabel: string; importHelp: string; ledgerLabel: string }
> = {
  wallet: {
    itemName: 'wallet movement',
    importLabel: 'Import wallet CSV',
    importHelp: 'Use the broker’s wallet CSV with deposit and withdrawal entries.',
    ledgerLabel: 'Wallet movements',
  },
  dividends: {
    itemName: 'dividend credit',
    importLabel: 'Import dividend CSV',
    importHelp:
      'Use INDmoney’s US dividend CSV, the same file as in Dividends. USD after tax is credited to the wallet.',
    ledgerLabel: 'Dividend credits',
  },
  trades: {
    itemName: 'trade',
    importLabel: 'Import trades CSV',
    importHelp: 'Use the broker’s trade CSV with executed buys and sells.',
    ledgerLabel: 'US trades',
  },
};

@Component({
  selector: 'app-foreign-ledger',
  imports: [
    ActionMenu,
    ButtonModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    FormsModule,
    DataTable,
    CardTemplate,
    CellTemplate,
    DateInput,
    EditDialog,
    ErrorState,
    ListFilters,
    ListSkeleton,
    MoneyPipe,
    CsvImportFields,
    ImportCheck,
    QuickSelect,
    TagModule,
  ],
  templateUrl: './foreign-ledger.html',
  styleUrl: './foreign-ledger.scss',
  host: { class: 'holdings-ledger' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForeignLedgerPanel {
  private readonly notifications = inject(SuccessNotifications);
  readonly ledger = input.required<'wallet' | 'trades'>();
  protected readonly walletView = signal<'wallet' | 'dividends'>('wallet');
  protected readonly walletViews = [
    { label: 'Movements', value: 'wallet' },
    { label: 'Dividends', value: 'dividends' },
  ];
  protected readonly view = computed(() =>
    this.ledger() === 'wallet' ? this.walletView() : 'trades',
  );
  protected readonly bp = inject(BreakpointService);
  protected readonly holdings = inject(HoldingsService);
  protected readonly portfolios = inject(PortfolioService);
  private readonly service = inject(ForeignEquityService);
  private readonly refresher = inject(RefreshService);
  private readonly data = signal<ForeignEntry[] | null>(null);
  protected readonly failed = signal(false);
  protected readonly loading = computed(() => this.data() === null && !this.failed());
  protected readonly rows = computed(
    () => this.data()?.filter((row) => this.portfolios.scopeIds().includes(row.portfolio_id)) ?? [],
  );
  /** Filter sheet choices; a choice that no longer has entries counts as All. */
  private readonly chosenFilter = signal<LedgerFilter>(NO_LEDGER_FILTER);
  protected readonly sort = signal<Sort>({ key: 'entry_date', order: -1 });
  private readonly years = computed(() => ledgerYears(this.rows()));
  private readonly symbols = computed(() => ledgerSymbols(this.rows()));
  private readonly filter = computed<LedgerFilter>(() => {
    const { fy, side, symbol } = this.chosenFilter();
    return {
      fy: this.years().includes(fy as number) ? fy : 'all',
      side: FOREIGN_SIDES[this.view()].includes(side) ? side : '',
      symbol: this.symbols().includes(symbol) ? symbol : '',
    };
  });
  /** The rows shown: in scope, filtered and sorted. Totals add up these rows. */
  protected readonly visible = computed(() =>
    sortLedgerRows(filterLedgerRows(this.rows(), this.filter()), this.sort()),
  );
  protected readonly listFilters = computed(() => {
    const view = this.view();
    const filter = this.filter();
    const set = (change: Partial<LedgerFilter>) =>
      this.chosenFilter.update((current) => ({ ...current, ...change }));
    const filters: ListFilter[] = [
      listFilter(
        'Financial year',
        [
          { label: 'All years', value: 'all' as const },
          ...this.years().map((start) => ({ label: fyLabel(start), value: start })),
        ],
        filter.fy,
        (fy: number | 'all') => set({ fy }),
      ),
    ];
    if (view !== 'wallet') {
      filters.push(
        listFilter(
          'Stock',
          [
            { label: 'All stocks', value: '' },
            ...this.symbols().map((symbol) => ({ label: symbol, value: symbol })),
          ],
          filter.symbol,
          (symbol: string) => set({ symbol }),
        ),
      );
    }
    if (view !== 'dividends') {
      filters.push(
        listFilter(
          view === 'wallet' ? 'Type' : 'Side',
          [
            { label: view === 'wallet' ? 'All movements' : 'Buys and sells', value: '' },
            ...FOREIGN_SIDES[view].map((side) => ({ label: this.titleCase(side), value: side })),
          ],
          filter.side,
          (side: string) => set({ side }),
        ),
      );
    }
    return filters;
  });
  protected readonly cash = computed(() => this.holdings.foreignCash(this.portfolios.scopeIds()));
  protected readonly active = computed(() =>
    this.portfolios
      .active()
      .filter((p) => this.portfolios.scope() === null || this.portfolios.scope() === p.id),
  );
  protected readonly fields = computed(() => FOREIGN_FIELDS[this.view()]);
  protected readonly sides = computed(() =>
    FOREIGN_SIDES[this.view()].map((value) => ({ value, label: this.titleCase(value) })),
  );
  protected readonly totalLabel = computed(() =>
    this.view() === 'wallet' ? 'Net movements' : 'Dividend totals',
  );
  protected readonly totalFields = computed(() => {
    const keys =
      this.view() === 'wallet'
        ? ['inr_amount', 'gst', 'tcs', 'bank_fee', 'amount']
        : ['gross_amount', 'tax_withheld', 'amount'];
    return this.fields().filter(([key]) => keys.includes(key));
  });
  protected readonly totals = computed(() => {
    const rows = this.visible();
    const view = this.view();
    if (view === 'trades' || !rows.length) return null;

    const totals: Record<string, string> = {
      [view === 'wallet' ? 'side' : 'symbol']: this.totalLabel(),
    };
    for (const [key] of this.totalFields()) {
      let total: number | null = null;
      for (const row of rows) {
        const amount = row[key];
        if (amount == null) continue;
        const withdrawal = row.side === 'withdrawal' && (key === 'amount' || key === 'inr_amount');
        total = (total ?? 0) + Number(amount) * (withdrawal ? -1 : 1);
      }
      totals[key] = this.display(key, total?.toString());
    }
    return totals;
  });
  protected readonly ledgerColumns = computed(() => {
    const lead = this.view() === 'wallet' ? 'side' : 'symbol';
    // Imported credits have no company name, so the column shows only when some row has one.
    const named = this.rows().some((row) => row.name);
    const fields = this.fields().filter(([key]) => key !== 'name' || named);
    return [
      ...fields.filter(([key]) => key === lead),
      ...fields.filter(([key]) => key !== lead),
    ].map(([key, header]) => ({
      key,
      header,
      type: 'custom' as const,
      footerType: 'text' as const,
      sortable: true,
      alignEnd: key !== 'entry_date' && key !== 'symbol' && key !== 'side' && key !== 'name',
    }));
  });
  protected readonly columns = computed<Column<ForeignEntry>[]>(() => [
    ...this.ledgerColumns(),
    ...(this.portfolios.scope() === null
      ? [{ key: 'portfolio_id', header: 'Portfolio', type: 'custom' as const, sortable: false }]
      : []),
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ]);
  protected readonly previewColumns = computed(() => {
    // The import preview lists the file's rows in order: no sorting.
    const columns = this.ledgerColumns().map((column) => ({ ...column, sortable: false }));
    if (this.view() !== 'dividends') {
      return columns.filter(({ key }) => ['entry_date', 'symbol', 'side', 'amount'].includes(key));
    }
    const labels: Record<string, string> = {
      gross_amount: 'Gross (USD)',
      tax_withheld: 'Tax withheld (USD)',
      amount: 'Net (USD)',
      exchange_rate: '₹ per $',
    };
    const rated = this.fileRows().some((row) => row['exchange_rate']);
    return columns
      .filter(({ key }) => key !== 'name' && (key !== 'exchange_rate' || rated))
      .map((column) => ({ ...column, header: labels[column.key] ?? column.header }));
  });
  protected readonly plan = computed(() =>
    planLedgerImport(this.fileRows().length, this.matches(), this.choices()),
  );
  /**
   * New dividends for a stock and date the portfolio already has under other amounts. The same
   * credit from another report reads as new, so it would be added to the cash twice.
   */
  protected readonly sameDay = computed<ReadonlySet<number>>(() => {
    if (this.mode() !== 'import' || this.view() !== 'dividends') return new Set();
    const key = (row: { symbol?: string | null; entry_date?: string | null }) =>
      `${row.symbol} ${row.entry_date}`;
    const recorded = new Set(
      this.rows()
        .filter((row) => row.portfolio_id === this.portfolioId())
        .map(key),
    );
    return new Set(
      this.plan()
        .filter(({ line, saved }) => {
          return saved === false && recorded.has(key(this.fileRows()[line - 1]));
        })
        .map(({ line }) => line),
    );
  });
  protected readonly sameDayTicked = computed(
    () => this.plan().filter((row) => row.included && this.sameDay().has(row.line)).length,
  );
  protected readonly picks = computed(() => importPicks(this.plan().map((row) => row.saved)));
  /** Status appears once Preview has compared the file with the ledger. */
  protected readonly matchesKnown = computed(() => this.matches().compared.size > 0);
  protected readonly previewTableColumns = computed<Column<LedgerPreviewRow>[]>(() => [
    IMPORT_CHECK_COLUMN,
    ...this.previewColumns(),
    ...(this.matchesKnown() ? [IMPORT_STATUS_COLUMN] : []),
  ]);
  protected readonly previewRows = computed<LedgerPreviewRow[]>(() =>
    this.plan().map((row) => ({ ...row, fields: this.fileRows()[row.line - 1] })),
  );
  protected readonly csvPorts = computed(() =>
    this.options().map((p) => ({ label: p.name, value: p.id })),
  );
  protected readonly fileError = signal('');
  protected readonly reading = signal(false);
  protected readonly mode = signal<'add' | 'edit' | 'import' | 'start' | null>(null);
  protected readonly portfolioId = signal('');
  protected readonly editing = signal<ForeignEntry | null>(null);
  protected readonly form = signal<ForeignFields>({});
  protected readonly fileRows = signal<ForeignFields[]>([]);
  private readonly opened = signal<{ form: ForeignFields; portfolioId: string } | null>(null);
  protected readonly dirty = computed(() => {
    const opened = this.opened();
    return (
      this.fileRows().length > 0 ||
      this.portfolioId() !== opened?.portfolioId ||
      JSON.stringify(this.form()) !== JSON.stringify(opened.form)
    );
  });
  protected readonly reviewed = signal<ForeignPreview | null>(null);
  private readonly matches = signal(NO_MATCHES);
  /** Ticks changed by hand, by line of the file. */
  private readonly choices = signal<ImportChoices<number>>(new Map());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal('');
  protected readonly date = formatDate;
  private loadVersion = 0;

  protected readonly previewPositions = computed(() =>
    Object.entries(this.reviewed()?.positions ?? {})
      .map(([symbol, quantity]) => ({ symbol, quantity: formatUnits(Number(quantity), 6) }))
      .sort((a, b) => a.symbol.localeCompare(b.symbol)),
  );
  /** What applying does, in a sentence: "29 entries will be imported. 2 left out." */
  protected readonly reviewHeadline = computed(() => {
    const review = this.reviewed();
    if (!review) return '';
    if (this.mode() === 'start') {
      const { retired } = review;
      if (!retired) return 'No US holdings to remove.';
      return `${retired} US ${retired === 1 ? 'holding' : 'holdings'} will be removed.`;
    }
    const { added } = review;
    const left = this.plan().length - added;
    const imported = added
      ? `${added} ${added === 1 ? 'entry' : 'entries'} will be imported.`
      : 'Nothing new to import.';
    return left ? `${imported} ${left} left out.` : imported;
  });
  protected readonly legacy = computed(() =>
    this.holdings
      .legacyUs()
      .some((row) => this.active().some((portfolio) => portfolio.id === row.portfolio_id)),
  );
  protected readonly options = computed(() =>
    this.active().filter((portfolio) => {
      const legacy = this.holdings.legacyUs().some((row) => row.portfolio_id === portfolio.id);
      return this.mode() === 'start' ? legacy : !legacy;
    }),
  );
  protected readonly writable = computed(() =>
    this.active().some(
      (portfolio) => !this.holdings.legacyUs().some((row) => row.portfolio_id === portfolio.id),
    ),
  );
  private readonly viewMeta = computed(() => VIEW_META[this.view()]);
  protected readonly itemName = computed(() => this.viewMeta().itemName);
  protected readonly importLabel = computed(() => this.viewMeta().importLabel);
  protected readonly importHelp = computed(() => this.viewMeta().importHelp);
  protected readonly ledgerLabel = computed(() => this.viewMeta().ledgerLabel);

  constructor() {
    effect(() => {
      this.refresher.tick();
      void this.refresher.track(this.load(this.view()));
    });
  }

  protected async load(ledger: ForeignLedger): Promise<void> {
    const version = ++this.loadVersion;
    this.data.set(null);
    this.failed.set(false);
    const rows = await this.service.list(ledger);
    if (version !== this.loadVersion) return;
    this.data.set(rows);
    this.failed.set(rows === null);
    if (rows) this.refresher.markUpdated();
  }

  /** Movements or Dividends: each list starts unfiltered, newest first. */
  protected chooseWalletView(view: 'wallet' | 'dividends'): void {
    if (view === this.walletView()) return;
    this.walletView.set(view);
    this.chosenFilter.set(NO_LEDGER_FILTER);
    this.sort.set({ key: 'entry_date', order: -1 });
  }

  protected openDividendImport(): void {
    this.chooseWalletView('dividends');
    this.open('import');
  }

  protected open(mode: 'add' | 'edit' | 'import' | 'start', row?: ForeignEntry): void {
    this.mode.set(mode);
    this.portfolioId.set(
      row?.portfolio_id ?? (this.options().length === 1 ? this.options()[0].id : ''),
    );
    this.editing.set(row ?? null);
    this.form.set(
      row
        ? Object.fromEntries(this.fields().map(([key]) => [key, row[key] ?? '']))
        : { entry_date: localIsoDate(), side: FOREIGN_SIDES[this.view()][0], commission: '0' },
    );
    this.opened.set({ form: this.form(), portfolioId: this.portfolioId() });
    this.fileRows.set([]);
    this.fileError.set('');
    this.resetPreview();
    this.status.set('');
  }

  protected setField(key: string, value: string): void {
    this.form.update((form) => ({ ...form, [key]: value }));
  }

  protected selectPortfolio(id: string): void {
    this.portfolioId.set(id);
    this.resetPreview();
  }

  protected resetPreview(): void {
    this.reviewed.set(null);
    this.matches.set(NO_MATCHES);
    this.choices.set(new Map());
    this.error.set(null);
  }

  protected async read(file: File | undefined): Promise<void> {
    this.resetPreview();
    this.fileRows.set([]);
    this.fileError.set('');
    if (!file) return;
    if (file.size > 1024 * 1024) {
      this.fileError.set('Choose a CSV file smaller than 1 MB.');
      return;
    }
    this.reading.set(true);
    try {
      this.fileRows.set(parseForeignCsv(this.view(), await file.text()));
    } catch (error) {
      this.fileError.set(error instanceof Error ? error.message : 'Could not read the CSV.');
    } finally {
      this.reading.set(false);
    }
  }

  protected choose({ line, saved }: LedgerImportRow, include: boolean): void {
    this.reviewed.set(null);
    this.error.set(null);
    this.choices.update((choices) => withImportChoice(choices, line, include, !saved));
  }

  protected chooseMany(pick: ImportPick): void {
    const rows = this.plan().map(({ line, saved }) => ({ key: line, saved }));
    this.reviewed.set(null);
    this.error.set(null);
    this.choices.set(choicesForPick(pick, rows));
  }

  protected rowStatus({ line, saved }: LedgerImportRow): string {
    if (saved === null) return 'Not compared yet';
    if (this.sameDay().has(line)) return 'Same date saved';
    return saved ? 'Already saved' : 'New';
  }

  protected rowSummary(line: number): string {
    const row = this.fileRows()[line - 1];
    return [
      row['entry_date'],
      row['symbol'],
      this.titleCase(row['side'] ?? ''),
      formatMoney(Number(row['amount']), 'USD'),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected async save(remove = false): Promise<void> {
    const mode = this.mode();
    if (!mode || this.busy() || this.reading()) return;
    if (!this.portfolioId()) {
      this.error.set('Choose a portfolio.');
      return;
    }
    const requiresReview = mode === 'import' || mode === 'start';
    const expected = this.reviewed();
    const preview = requiresReview && expected === null;
    try {
      this.busy.set(true);
      this.error.set(null);
      const request = ledgerImportRequest(this.plan());
      let entries: ReturnType<typeof validateForeignFields>[];
      if (remove || mode === 'start') {
        entries = [];
      } else if (mode === 'import') {
        entries = request.lines.map((line) => this.fileRows()[line - 1]);
      } else {
        entries = [validateForeignFields(this.view(), this.form())];
      }
      if (mode === 'import' && !this.fileRows().length) throw new Error('Choose a valid CSV file.');
      if (mode === 'import' && !this.plan().some((row) => row.included)) {
        throw new Error('Tick at least one entry to import.');
      }
      const { result, error } = await this.service.write({
        target_portfolio: this.portfolioId(),
        ledger: this.view() === 'dividends' ? 'wallet' : this.ledger(),
        operation: remove ? 'delete' : mode,
        entries,
        entry_id: this.editing()?.id,
        preview,
        expected: expected ? { ...expected } : undefined,
        include_duplicates: mode === 'import' ? request.again : [],
      });
      if (error || !result) {
        this.reviewed.set(null);
        this.error.set(error ?? 'Could not save this ledger.');
        return;
      }
      if (preview) {
        this.reviewed.set(result);
        this.matches.update((matches) => withPreview(matches, request, result.skipped));
        return;
      }
      if (mode === 'import') {
        const left = this.fileRows().length - result.added;
        this.status.set(
          `Imported ${result.added} ${result.added === 1 ? 'entry' : 'entries'}. Left out ${left}.`,
        );
      }
      this.mode.set(null);
      let notification: string;
      if (mode === 'import') {
        notification = 'Ledger import complete';
      } else if (mode === 'start') {
        notification = 'US ledger is ready';
      } else if (remove) {
        notification = 'Ledger entry deleted';
      } else {
        notification = 'Ledger entry saved';
      }
      this.notifications.show(notification);
      await this.load(this.view());
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not save this ledger.');
    } finally {
      this.busy.set(false);
    }
  }

  protected portfolioName(id: string): string {
    return this.portfolios.portfolios().find((p) => p.id === id)?.name ?? '';
  }

  protected titleCase(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  protected display(key: string, value: string | null | undefined): string {
    if (key === 'entry_date') return this.date(value);
    if (key === 'side') return this.titleCase(value ?? '');
    if (value == null) return '—';
    if (['amount', 'price', 'commission', 'gross_amount', 'tax_withheld'].includes(key)) {
      return formatMoney(Number(value), 'USD', { digits: key === 'price' ? 4 : 2 });
    }
    if (['inr_amount', 'gst', 'tcs', 'bank_fee'].includes(key)) {
      return formatMoney(Number(value), 'INR', { digits: 2 });
    }
    if (key === 'quantity') return formatUnits(Number(value), 12);
    return value;
  }

  protected asNumber(value: string): number {
    return Number(value);
  }
}
