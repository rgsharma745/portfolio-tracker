import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { TagModule } from '@openng/optimus-ui/tag';
import { localIsoDate } from '../../core/calc/common';
import type { StockReturn } from '../../core/calc/stock-trades';
import { PortfolioService } from '../../core/data/portfolio.service';
import { StockTradesService } from '../../core/data/stock-trades.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
import { formatPercent } from '../../shared/format/money';
import { formatDate } from '../../shared/format/number';
import { PlFilter, Sort, filterByPl, matchesSearch, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { ActionMenu } from '../../shared/ui/action-menu';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { ErrorState } from '../../shared/ui/error-state';
import { ListFilters, listFilter } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { SOLD_CSV_COLUMNS, SoldStockRow, buildSoldRows } from './sold-stock-rows';

const RETURNS: { label: string; value: PlFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Gainers', value: 'gainers' },
  { label: 'Losers', value: 'losers' },
];

/** Indian stocks › Sold: stocks with every share sold, worked out from the trades. */
@Component({
  selector: 'app-sold-stocks-panel',
  imports: [
    FormsModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    TagModule,
    ActionMenu,
    CardTemplate,
    CellTemplate,
    DataTable,
    ErrorState,
    FooterTemplate,
    ListFilters,
    ListSkeleton,
    MoneyPipe,
    PlColorDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sold-stocks-panel.html',
  styleUrls: ['./stock-trades-panel.scss', './sold-stocks-panel.scss'],
  host: { class: 'holdings-ledger' },
})
export class SoldStocksPanel {
  protected readonly trades = inject(StockTradesService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);

  /** The fully sold stocks in scope. */
  readonly stocks = input.required<readonly StockReturn[]>();

  protected readonly search = signal('');
  protected readonly sort = signal<Sort>({ key: 'soldOn', order: -1 });
  private readonly returns = signal<PlFilter>('all');
  protected readonly listFilters = computed(() => [
    listFilter('Returns', RETURNS, this.returns(), (value) => this.returns.set(value)),
  ]);

  protected readonly showPortfolio = computed(() => this.portfolios.scope() === null);
  protected readonly rows = computed(() =>
    buildSoldRows(this.stocks(), new Map(this.portfolios.portfolios().map((p) => [p.id, p.name]))),
  );
  /** The rows shown. Totals add up these rows. */
  protected readonly visible = computed(() =>
    sortRows(
      filterByPl(
        this.rows().filter((row) => matchesSearch(this.search(), row.symbol)),
        this.returns(),
      ),
      this.sort(),
    ),
  );
  protected readonly totals = computed(() => {
    const rows = this.visible();
    if (!rows.length) return null;
    const sum = (key: 'bought' | 'sold' | 'pl') => rows.reduce((total, r) => total + r[key], 0);
    return { count: rows.length, bought: sum('bought'), sold: sum('sold'), pl: sum('pl') };
  });

  protected readonly columns = computed<Column<SoldStockRow>[]>(() => [
    { key: 'symbol', header: 'Symbol', type: 'custom', sortable: true },
    { key: 'soldOn', header: 'Last sold', type: 'date' },
    { key: 'bought', header: 'Bought', type: 'money' },
    { key: 'sold', header: 'Sold', type: 'money' },
    { key: 'pl', header: 'Profit', type: 'pl' },
    { key: 'xirr', header: 'XIRR', type: 'custom', sortable: true, alignEnd: true },
    ...(this.showPortfolio()
      ? [{ key: 'portfolio', header: 'Portfolio', type: 'text', sortable: false } as const]
      : []),
  ]);

  protected readonly formatDate = formatDate;

  protected xirr(value: number | null): string {
    return value === null ? '—' : formatPercent(value * 100);
  }

  protected exportCsv(): void {
    downloadText(
      `sold-stocks-${localIsoDate()}.csv`,
      toCsv(SOLD_CSV_COLUMNS, this.visible()),
      'text/csv;charset=utf-8',
    );
  }
}
