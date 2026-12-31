import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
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
import { TabsModule } from '@openng/optimus-ui/tabs';
import { HoldingWarning } from '../../shared/ui/holding-warning';
import { dayChangePercent, localIsoDate, sumValuations } from '../../core/calc/common';
import { mfTotals } from '../../core/calc/mf';
import { MfAllocationItem } from '../../core/calc/mf-category';
import { CamsService } from '../../core/data/cams.service';
import { ConnectionsService } from '../../core/data/connections.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { lastSync } from '../../core/data/last-sync';
import { MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
import { formatMoney, formatPercent } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { SchemeName, splitSchemeName } from '../../shared/format/scheme-name';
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
import { HoldingCard } from '../../shared/ui/holding-card';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { ListToolbar } from '../../shared/ui/list-toolbar';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { StatCard } from '../../shared/ui/stat-card';
import { SyncedChip } from '../../shared/ui/synced-chip';
import { CamsSyncPanel } from './cams-sync';
import { MfAllocationView } from './mf-allocation';
import { MfForm, emptyMfForm, mfFormFrom, validateMfForm } from './mf-form';
import { MF_CSV_COLUMNS, MfRow, buildMfRows } from './mf-rows';
import { MfTransactionsDialog } from './mf-transactions-dialog';

type MfView = 'holdings' | 'allocation';

/** Mutual funds: totals, then the holdings (table or cards, add/edit, CSV) or their allocation. */
@Component({
  selector: 'app-mf-page',
  imports: [
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TabsModule,
    HoldingWarning,
    CardTemplate,
    CellTemplate,
    DataTable,
    FooterTemplate,
    EditDialog,
    EmptyState,
    ErrorState,
    HoldingCard,
    ListSkeleton,
    ListToolbar,
    MoneyPipe,
    PlColorDirective,
    StatCard,
    SyncedChip,
    CamsSyncPanel,
    MfAllocationView,
    MfTransactionsDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mf-page.html',
  styleUrl: './mf-page.scss',
})
export class MfPage {
  protected readonly holdings = inject(HoldingsService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly transactionService = inject(MfTransactionsService);
  protected readonly bp = inject(BreakpointService);
  private readonly cams = inject(CamsService);
  private readonly connections = inject(ConnectionsService);
  private readonly camsPanel = viewChild.required(CamsSyncPanel);
  private readonly today = localIsoDate();

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly views: { label: string; value: MfView }[] = [
    { label: 'Holdings', value: 'holdings' },
    { label: 'Allocation', value: 'allocation' },
  ];
  /** The open tab, kept in the address (`?view=allocation`) so a reload or link opens it. */
  protected readonly view = signal<MfView>(
    this.toView(this.route.snapshot.queryParamMap.get('view')) ?? 'holdings',
  );

  protected readonly search = signal('');
  protected readonly includeClosed = signal(false);
  protected readonly plFilter = signal<PlFilter>('all');
  protected readonly sort = signal<Sort>({ key: 'value', order: -1 });
  protected readonly sortOptions = [
    { label: 'Value', value: 'value' },
    { label: 'Invested', value: 'invested' },
    { label: 'Name', value: 'name' },
    { label: 'P&L', value: 'pl' },
    { label: 'P&L %', value: 'plPercent' },
    { label: 'XIRR', value: 'xirr' },
    { label: '1 Day Change', value: 'dayChange' },
  ];

  protected readonly dialog = new DialogForm<MfForm>('Mutual fund holding');
  protected readonly transactionDialog = signal<MfRow | null>(null);

  private readonly portfolioNames = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  protected readonly showPortfolio = computed(() => this.portfolios.scope() === null);

  protected readonly rows = computed(() =>
    buildMfRows(
      this.holdings.mf(),
      this.holdings.navQuotes(),
      this.portfolioNames(),
      this.portfolios.scopeIds(),
      this.today,
    ),
  );
  protected readonly totals = computed(() =>
    mfTotals(this.holdings.mf(), this.holdings.navQuotes(), this.portfolios.scopeIds(), this.today),
  );
  private readonly categories = computed(
    () => new Map(this.holdings.navs().map((nav) => [nav.scheme_code, nav.category])),
  );
  protected readonly allocationItems = computed<MfAllocationItem[]>(() =>
    this.rows().map((row) => ({
      schemeCode: row.code,
      schemeName: row.name,
      category: (row.code && this.categories().get(row.code)) || null,
      units: row.units,
      valuation: row.valuation,
    })),
  );
  protected readonly dailyPercent = computed(() =>
    dayChangePercent(this.totals().value, this.totals().dayChange),
  );
  private readonly scopeXirrRow = computed(() => {
    const scope = this.portfolios.scope();
    const rows = this.holdings.mfXirr();
    return scope === null
      ? rows.find((r) => r.scope === 'all')
      : rows.find((r) => r.scope === 'portfolio' && r.portfolio_id === scope);
  });
  protected readonly portfolioXirr = computed(() => this.scopeXirrRow()?.xirr ?? null);
  protected readonly liveXirr = computed(() => this.scopeXirrRow()?.live_xirr ?? null);
  private readonly positionXirr = computed(() => {
    const map = new Map<string, number | null>();
    for (const row of this.holdings.mfXirr()) {
      if (row.scope === 'position' && row.holding_id) {
        map.set(row.holding_id, row.xirr);
      }
    }
    return map;
  });
  protected readonly transactionXirr = computed(() => {
    const row = this.transactionDialog();
    return row && this.folioXirr(row);
  });
  protected readonly visible = computed(() => {
    const sort = this.sort();
    const rows = filterByPl(
      this.rows().filter(
        (row) =>
          (this.includeClosed() || row.units > 0) &&
          matchesSearch(this.search(), row.name, row.code, row.folio),
      ),
      this.plFilter(),
    );
    return sortRows(
      sort.key === 'xirr' ? rows.map((row) => ({ ...row, xirr: this.folioXirr(row) })) : rows,
      sort,
    );
  });
  protected readonly tableFooter = computed(() => {
    const t = sumValuations(this.visible().map((r) => r.valuation));
    return {
      invested: t.invested,
      value: t.value,
      pl: t.pl,
      plPercent: t.plPercent,
      dayChange: t.dayChange,
      dayChangePercent: dayChangePercent(t.value, t.dayChange),
    };
  });

  protected readonly columns = computed<Column<MfRow>[]>(() => [
    { key: 'name', header: 'Fund', type: 'custom', sortable: true },
    { key: 'value', header: 'Value', type: 'custom', sortable: true, alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'money' },
    { key: 'pl', header: 'P&L', type: 'pl' },
    { key: 'plPercent', header: 'P&L %', type: 'percent' },
    { key: 'dayChange', header: '1 Day Change', type: 'pl' },
    { key: 'dayChangePercent', header: '1 Day %', type: 'percent', sortable: false },
    { key: 'xirr', header: 'XIRR', type: 'custom', sortable: true, alignEnd: true },
    { key: 'units', header: 'Units', type: 'units', sortable: false },
    { key: 'nav', header: 'NAV', type: 'custom', alignEnd: true },
    ...(this.showPortfolio()
      ? [{ key: 'portfolio', header: 'Portfolio', type: 'text', sortable: false } as const]
      : []),
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ]);

  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected readonly canSync = computed(() => this.connections.camsPortfolios().length > 0);
  /** The latest CAMS import into the selected portfolio; null for All, or when there is none. */
  protected readonly camsSyncedAt = computed(
    () => lastSync(this.cams.lastSyncs(), this.portfolios.scope())?.at ?? null,
  );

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

  private toView(value: unknown): MfView | null {
    return this.views.find((v) => v.value === value)?.value ?? null;
  }

  protected syncFromCams(): void {
    this.camsPanel().open();
  }

  protected schemeName(row: MfRow): SchemeName {
    return splitSchemeName(row.name);
  }

  protected nav(value: number | null): string {
    return formatMoney(value, 'INR', { digits: 2 });
  }

  protected units(value: number): string {
    return formatUnits(value);
  }

  protected date(value: string | null): string {
    return formatDate(value);
  }

  protected xirr(value: number | null): string {
    return value === null ? '—' : formatPercent(value * 100);
  }

  protected folioXirr(row: MfRow): number | null {
    return this.positionXirr().get(row.holding.id) ?? null;
  }

  protected quoteWarning(row: MfRow): string | null {
    if (row.units === 0) return null;
    if (row.value === null) return 'No NAV available.';
    return row.stale ? `NAV from ${formatDate(row.navDate)}: older than 4 days.` : null;
  }

  protected add(): void {
    this.dialog.show(emptyMfForm(this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? ''));
  }

  protected edit(row: MfRow): void {
    this.dialog.show(mfFormFrom(row.holding), row.id);
  }

  protected showTransactions(row: MfRow): void {
    this.transactionDialog.set(row);
  }

  protected closeTransactions(): void {
    this.transactionDialog.set(null);
  }

  constructor() {
    editFromLink((id) => {
      const holding = this.holdings.mf().find((h) => h.id === id);
      return holding ? () => this.dialog.show(mfFormFrom(holding), id) : null;
    });
  }

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected save(): void {
    void this.dialog.submit(validateMfForm, (value, id) =>
      this.holdings.saveMf(value, id ?? undefined),
    );
    if (Object.values(this.dialog.errors()).some(Boolean)) {
      afterNextRender(
        () => {
          this.element.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
        },
        { injector: this.injector },
      );
    }
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.holdings.remove('mf_holdings', id));
  }

  protected exportCsv(): void {
    downloadText(
      `mutual-funds-${this.today}.csv`,
      toCsv(MF_CSV_COLUMNS, this.visible()),
      'text/csv;charset=utf-8',
    );
  }
}
