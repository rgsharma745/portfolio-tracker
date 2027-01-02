import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TagModule } from '@openng/optimus-ui/tag';
import { fyLabel, inPortfolios, localIsoDate } from '../../core/calc/common';
import { currentSymbols, tradeTotals } from '../../core/calc/stock-trades';
import { HoldingsService } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { StockTradesService } from '../../core/data/stock-trades.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
import { formatDate, formatUnits } from '../../shared/format/number';
import { Sort, matchesSearch } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { ActionMenu } from '../../shared/ui/action-menu';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { ErrorState } from '../../shared/ui/error-state';
import { ListFilters, listFilter } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { SuggestInput } from '../../shared/ui/suggest-input';
import {
  LedgerFilter,
  NO_LEDGER_FILTER,
  filterLedgerRows,
  ledgerSymbols,
  ledgerYears,
  sortLedgerRows,
} from './foreign-ledger-list';
import {
  StockTradeForm,
  emptyTradeForm,
  tradeFormFrom,
  validateTradeForm,
} from './stock-trade-form';
import { SymbolMapDialog } from './symbol-map-dialog';
import type { TradeSide } from './stock-trade-import';
import { StockTradeImportDialog } from './stock-trade-import-dialog';
import {
  StockTradeRow,
  TRADE_CSV_COLUMNS,
  buildTradeRows,
  sideLabel,
  tradePrice,
} from './stock-trade-rows';

/** Indian stocks › Trades: the trade history kept beside the holdings. */
@Component({
  selector: 'app-stock-trades-panel',
  imports: [
    FormsModule,
    ButtonModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    SelectModule,
    SelectButtonModule,
    TagModule,
    ActionMenu,
    CardTemplate,
    CellTemplate,
    DataTable,
    DateInput,
    EditDialog,
    ErrorState,
    FooterTemplate,
    ListFilters,
    ListSkeleton,
    MoneyPipe,
    StockTradeImportDialog,
    SuggestInput,
    SymbolMapDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stock-trades-panel.html',
  styleUrl: './stock-trades-panel.scss',
  host: { class: 'holdings-ledger' },
})
export class StockTradesPanel {
  protected readonly trades = inject(StockTradesService);
  private readonly holdings = inject(HoldingsService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly today = localIsoDate();

  protected readonly sides: { label: string; value: TradeSide }[] = [
    { label: 'Buy', value: 'buy' },
    { label: 'Sell', value: 'sell' },
  ];
  protected readonly dialog = new DialogForm<StockTradeForm>('Trade');
  protected readonly search = signal('');
  protected readonly sort = signal<Sort>({ key: 'entry_date', order: -1 });
  /** Filter sheet choices; a choice that no longer has trades counts as All. */
  private readonly chosenFilter = signal<LedgerFilter>(NO_LEDGER_FILTER);

  protected readonly showPortfolio = computed(() => this.portfolios.scope() === null);
  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );
  private readonly portfolioNames = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  protected readonly rows = computed(() => {
    const trades = inPortfolios(this.trades.entries(), this.portfolios.scopeIds());
    const held = this.holdings.stocks().filter(({ market }) => market === 'IN');
    return buildTradeRows(
      trades,
      this.portfolioNames(),
      currentSymbols(trades, held, this.trades.symbolMap()),
    );
  });
  private readonly years = computed(() => ledgerYears(this.rows()));
  private readonly symbols = computed(() => ledgerSymbols(this.rows()));
  private readonly filter = computed<LedgerFilter>(() => {
    const { fy, side, symbol } = this.chosenFilter();
    return {
      fy: this.years().includes(fy as number) ? fy : 'all',
      side,
      symbol: this.symbols().includes(symbol) ? symbol : '',
    };
  });
  protected readonly listFilters = computed(() => {
    const { fy, side, symbol } = this.filter();
    const set = (change: Partial<LedgerFilter>) =>
      this.chosenFilter.update((current) => ({ ...current, ...change }));
    return [
      listFilter(
        'Financial year',
        [
          { label: 'All years', value: 'all' as const },
          ...this.years().map((start) => ({ label: fyLabel(start), value: start })),
        ],
        fy,
        (value: number | 'all') => set({ fy: value }),
      ),
      listFilter(
        'Stock',
        [
          { label: 'All stocks', value: '' },
          ...this.symbols().map((value) => ({ label: value, value })),
        ],
        symbol,
        (value: string) => set({ symbol: value }),
      ),
      listFilter('Side', [{ label: 'Buys and sells', value: '' }, ...this.sides], side, (value) =>
        set({ side: value }),
      ),
    ];
  });
  /** The rows shown: searched, filtered and sorted. Totals add up these rows. */
  protected readonly visible = computed(() =>
    sortLedgerRows(
      filterLedgerRows(this.rows(), this.filter()).filter((row) =>
        matchesSearch(this.search(), row.symbol, row.tradedAs),
      ),
      this.sort(),
    ),
  );
  protected readonly totals = computed(() => {
    const rows = this.visible();
    return rows.length
      ? { count: rows.length, ...tradeTotals(rows.map(({ trade }) => trade)) }
      : null;
  });

  protected readonly columns = computed<Column<StockTradeRow>[]>(() => [
    { key: 'symbol', header: 'Symbol', type: 'custom', sortable: true },
    { key: 'entry_date', header: 'Date', type: 'date' },
    { key: 'side', header: 'Side', type: 'custom', sortable: true },
    { key: 'quantity', header: 'Quantity', type: 'units' },
    { key: 'price', header: 'Price', type: 'custom', sortable: true, alignEnd: true },
    { key: 'amount', header: 'Amount', type: 'custom', sortable: true, alignEnd: true },
    ...(this.showPortfolio()
      ? [{ key: 'portfolio', header: 'Portfolio', type: 'text', sortable: false } as const]
      : []),
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ]);

  /** Symbols held or traded, for the form's suggestions. */
  protected readonly knownSymbols = computed(() => {
    const held = this.holdings.stocks().filter(({ market }) => market === 'IN');
    const symbols = [...held, ...this.trades.entries()].map(({ symbol }) => symbol);
    return [...new Set(symbols)].sort((a, b) => a.localeCompare(b));
  });

  protected readonly formatDate = formatDate;
  protected readonly formatUnits = formatUnits;
  protected readonly sideLabel = sideLabel;
  protected readonly price = tradePrice;

  protected editLabel(row: StockTradeRow): string {
    return `Edit ${row.symbol} ${row.side} from ${formatDate(row.entry_date)}`;
  }

  protected add(): void {
    const portfolio = this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
    this.dialog.show(emptyTradeForm(portfolio, this.today));
  }

  protected edit(row: StockTradeRow): void {
    this.dialog.show(tradeFormFrom(row.trade), row.id);
  }

  protected save(): void {
    void this.dialog.submit(validateTradeForm, (value, id) =>
      this.trades.save(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.trades.remove(id));
  }

  protected exportCsv(): void {
    downloadText(
      `stock-trades-${this.today}.csv`,
      toCsv(TRADE_CSV_COLUMNS, this.visible()),
      'text/csv;charset=utf-8',
    );
  }
}
