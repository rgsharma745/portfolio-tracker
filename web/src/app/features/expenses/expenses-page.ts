import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { TagModule } from '@openng/optimus-ui/tag';
import { addMonths, monthStart } from '../../core/calc/cards';
import { inPortfolios, localIsoDate } from '../../core/calc/common';
import {
  CashFlow,
  CategoryMonthRow,
  EntryKind,
  budgetTotals,
  cashFlow,
  categoryMonth,
  entryKind,
  expenseYear,
  inMonth,
} from '../../core/calc/expenses';
import { ExpensesService } from '../../core/data/expenses.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMoney, formatShare } from '../../shared/format/money';
import { formatMonth } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { ActionMenu } from '../../shared/ui/action-menu';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { openFromLink } from '../../shared/ui/edit-from-link';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListFilters, listFilter } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PeriodNav } from '../../shared/ui/period-nav';
import { StatCard } from '../../shared/ui/stat-card';
import { CategoryManager } from './category-manager';
import { CategoryStarter } from './category-starter';
import { EntryDialog } from './entry-dialog';
import { PaidBy } from './expense-forms';
import { injectExpenseOptions } from './expense-options';
import { EntryRow, entryRows } from './expense-rows';
import { RECURRING_COLUMNS, RecurringPanel } from './recurring-panel';
import { YEAR_COLUMNS, YearPanel } from './year-panel';

export type ExpenseTab = 'month' | 'entries' | 'recurring' | 'year';
const TABS: readonly unknown[] = ['month', 'entries', 'recurring', 'year'] satisfies ExpenseTab[];

/**
 * Expenses and income of one month at a time: spending per category against its budget, and the
 * entries behind it, the recurring items to add, and the year as a whole.
 */
@Component({
  selector: 'app-expenses-page',
  imports: [
    ActionMenu,
    ButtonModule,
    CardTemplate,
    CategoryManager,
    CategoryStarter,
    CellTemplate,
    DataTable,
    EmptyState,
    EntryDialog,
    ErrorState,
    FooterTemplate,
    ListFilters,
    ListSkeleton,
    MoneyPipe,
    NgTemplateOutlet,
    PeriodNav,
    RecurringPanel,
    StatCard,
    TabsModule,
    TagModule,
    YearPanel,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './expenses-page.html',
  styleUrl: './expenses-page.scss',
})
export class ExpensesPage {
  protected readonly service = inject(ExpensesService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly options = injectExpenseOptions();

  private readonly entryDialog = viewChild.required(EntryDialog);

  protected readonly today = signal(localIsoDate());
  protected readonly month = signal(monthStart(this.today()));
  protected readonly tab = signal<ExpenseTab>('month');

  /** The month, or its year on the Year tab: what the arrows step through and the figures cover. */
  protected readonly unit = computed(() => (this.tab() === 'year' ? 'year' : 'month'));
  protected readonly monthLabel = computed(() => formatMonth(this.month()));
  protected readonly year = computed(() => Number(this.month().slice(0, 4)));
  protected readonly periodLabel = computed(() =>
    this.unit() === 'year' ? String(this.year()) : this.monthLabel(),
  );
  protected readonly isCurrent = computed(() => {
    const length = this.unit() === 'year' ? 4 : 7;
    return this.month().slice(0, length) === this.today().slice(0, length);
  });

  private readonly scoped = computed(() =>
    inPortfolios(this.service.entries(), this.portfolios.scopeIds()),
  );
  private readonly monthEntries = computed(() => inMonth(this.scoped(), this.month()));
  protected readonly flow = computed(() =>
    cashFlow(this.monthEntries(), this.service.categories()),
  );
  protected readonly yearReport = computed(() =>
    expenseYear(this.scoped(), this.service.categories(), this.year()),
  );
  protected readonly recurringSort = signal<Sort>({ key: 'date', order: 1 });
  protected readonly recurringColumns = RECURRING_COLUMNS;
  protected readonly yearSort = signal<Sort>({ key: 'month', order: 1 });
  protected readonly yearColumns = YEAR_COLUMNS;

  // Month tab
  private readonly categoryRows = computed(() =>
    categoryMonth(
      this.scoped(),
      this.service.categories(),
      this.service.budgets(),
      this.portfolios.scopeIds(),
      this.month(),
    ),
  );
  protected readonly budget = computed(() => budgetTotals(this.categoryRows()));
  protected readonly categorySort = signal<Sort>({ key: 'spent', order: -1 });
  protected readonly categories = computed(() =>
    sortRows(this.categoryRows(), this.categorySort()),
  );
  protected readonly categoryTotals = computed(() => ({
    spent: this.flow().spent,
    budget: this.budget()?.budget ?? null,
    left: this.budget()?.left ?? null,
    /** Some spending has no budget, so Spent and Budget do not add up to Left. */
    partly: this.categoryRows().some((row) => row.budget === null),
  }));
  protected readonly categoryColumns: Column<CategoryMonthRow>[] = [
    { key: 'name', header: 'Category', type: 'custom', sortable: true },
    { key: 'spent', header: 'Spent', type: 'money' },
    { key: 'budget', header: 'Budget', type: 'custom', sortable: true, alignEnd: true },
    { key: 'left', header: 'Left', type: 'custom', sortable: true, alignEnd: true },
    { key: 'used', header: 'Used', type: 'custom', sortable: true },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];

  protected readonly summary = computed(() =>
    this.unit() === 'year' ? this.yearReport().totals : this.flow(),
  );
  protected readonly savedNote = computed(() => savedNote(this.summary()));
  protected readonly average = computed(() => averageSpent(this.yearReport().months));
  protected readonly budgetText = computed(() => (this.budget() ? '' : 'Not set'));
  protected readonly budgetNote = computed(() => {
    const budget = this.budget();
    if (!budget) return 'Set one per category';
    const of = `of ${formatMoney(budget.budget, 'INR', { compact: this.bp.isMobile() })} budgeted`;
    return budget.over ? `${of} · ${budget.over} over` : of;
  });

  // Entries tab
  protected readonly entrySort = signal<Sort>({ key: 'date', order: -1 });
  private readonly kindFilter = signal<EntryKind | 'all'>('all');
  protected readonly categoryFilter = signal('');
  private readonly paidByFilter = signal<PaidBy>('');
  private readonly rows = computed<EntryRow[]>(() =>
    entryRows(
      this.monthEntries(),
      this.service.categories(),
      this.options.portfolioNames(),
      this.options.cardNames(),
    ),
  );
  protected readonly entries = computed(() =>
    sortRows(
      this.rows().filter(
        (row) =>
          (this.kindFilter() === 'all' || row.kind === this.kindFilter()) &&
          (!this.categoryFilter() || row.categoryId === this.categoryFilter()) &&
          (!this.paidByFilter() || row.paidBy === this.paidByFilter()),
      ),
      this.entrySort(),
    ),
  );
  protected readonly entryTotals = computed(() => {
    const shown = this.entries();
    return {
      ...cashFlow(
        shown.map((row) => row.entry),
        this.service.categories(),
      ),
    };
  });
  protected readonly entryFilters = computed(() => [
    listFilter(
      'Type',
      [
        { label: 'Expenses and income', value: 'all' as const },
        { label: 'Expenses', value: 'expense' as const },
        { label: 'Income', value: 'income' as const },
      ],
      this.kindFilter(),
      (kind) => this.kindFilter.set(kind),
    ),
    listFilter(
      'Category',
      (draft) => [
        { label: 'All categories', value: '' },
        ...this.service
          .categories()
          .filter((c) => draft['Type'] === 'all' || entryKind(c.kind) === draft['Type'])
          .map((c) => ({ label: c.name, value: c.id })),
      ],
      this.categoryFilter(),
      (id) => this.categoryFilter.set(id),
    ),
    listFilter(
      'Paid by',
      [{ label: 'Any way', value: '' }, ...this.options.paidBy(this.paidByFilter())],
      this.paidByFilter(),
      (value) => this.paidByFilter.set(value),
    ),
  ]);
  protected readonly entryColumns: Column<EntryRow>[] = [
    { key: 'category', header: 'Category', type: 'custom', sortable: true },
    { key: 'date', header: 'Date', type: 'custom', sortable: true, cellClass: 'w-px' },
    { key: 'paidByLabel', header: 'Paid by', sortable: true },
    { key: 'note', header: 'Note', type: 'custom' },
    { key: 'amount', header: 'Amount', type: 'custom', sortable: true, alignEnd: true },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];

  constructor() {
    // The app can stay open for days, so every load checks which day it is.
    effect(() => {
      this.service.entries();
      untracked(() => this.today.set(localIsoDate()));
    });
    // `/expenses?add=expense` (or income) opens the form, for a shortcut on the phone's home
    // screen. It waits for the first categories, because an entry needs one.
    openFromLink('add', (kind) => {
      const ready =
        this.service.loaded() &&
        this.service.categories().length > 0 &&
        this.portfolios.active().length > 0;
      if (!ready) return null;
      return () => this.add(kind === 'income' ? 'income' : 'expense', this.entryDialog());
    });
  }

  protected selectTab(value: string | number | undefined): void {
    if (!TABS.includes(value)) return;
    if (value === 'month') this.categoryFilter.set('');
    this.tab.set(value as ExpenseTab);
  }

  protected stepPeriod(by: 1 | -1): void {
    this.month.update((month) => addMonths(month, this.unit() === 'year' ? 12 * by : by));
  }

  protected goToToday(): void {
    this.today.set(localIsoDate());
    this.month.set(monthStart(this.today()));
  }

  /** A month in the Year tab opens it. */
  protected openMonth(month: string): void {
    this.month.set(month);
    this.selectTab('month');
  }

  protected addRecurring(panel: RecurringPanel): void {
    this.today.set(localIsoDate());
    this.tab.set('recurring');
    panel.add();
  }

  /** A category in the Month tab opens its entries. */
  protected showCategory(row: CategoryMonthRow): void {
    this.kindFilter.set('all');
    this.paidByFilter.set('');
    this.categoryFilter.set(row.id);
    this.tab.set('entries');
  }

  protected editCategory(row: CategoryMonthRow, manager: CategoryManager): void {
    const category = this.service.categories().find((c) => c.id === row.id);
    if (category) manager.edit(category);
  }

  protected add(kind: EntryKind, dialog: EntryDialog): void {
    this.today.set(localIsoDate());
    dialog.add(kind);
  }

  /** The list follows an entry saved into another month. */
  protected showMonthOf(date: string): void {
    this.month.set(monthStart(date));
  }

  protected used(row: CategoryMonthRow): string {
    return row.used === null ? '' : formatShare(row.used);
  }

  protected barWidth(row: CategoryMonthRow): number {
    return Math.min(row.used ?? 0, 100);
  }
}

/** Spent per month, over the months that have entries. */
function averageSpent(months: readonly CashFlow[]): { value: number | null; note: string } {
  const used = months.filter((month) => month.count > 0);
  if (!used.length) return { value: null, note: 'No entries yet' };
  const spent = used.reduce((sum, month) => sum + month.spent, 0);
  return {
    value: spent / used.length,
    note: `over ${used.length} ${used.length === 1 ? 'month' : 'months'} with entries`,
  };
}

function savedNote(flow: CashFlow): string {
  if (flow.savingsRate === null) return 'No income entered';
  if (flow.saved < 0) return 'Spent more than the income';
  return `${formatShare(flow.savingsRate)} of income`;
}
