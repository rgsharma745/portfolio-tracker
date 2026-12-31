import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoFocus } from '@openng/optimus-ui/autofocus';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TagModule } from '@openng/optimus-ui/tag';
import { ToggleSwitchModule } from '@openng/optimus-ui/toggleswitch';
import { EntryKind, budgetFor, entryKind } from '../../core/calc/expenses';
import { ExpenseCategory, ExpensesService } from '../../core/data/expenses.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMonth } from '../../shared/format/number';
import { closeOnBack } from '../../shared/ui/close-on-back';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import {
  CATEGORY_NAME_MAX,
  CategoryForm,
  budgetError,
  categoryFormFrom,
  emptyCategoryForm,
  validateCategoryForm,
} from './expense-forms';

interface CategoryRow {
  id: string;
  category: ExpenseCategory;
  name: string;
  kind: EntryKind;
  active: boolean;
  budget: number | null;
}

/**
 * Categories and budgets: the list, and a form for one category with its monthly budget in each
 * portfolio. The form takes the list's place while open.
 */
@Component({
  selector: 'app-category-manager',
  imports: [
    AutoFocus,
    ButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DialogModule,
    EditDialog,
    FormsModule,
    InputTextModule,
    MoneyPipe,
    SelectButtonModule,
    TagModule,
    ToggleSwitchModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './category-manager.html',
  styleUrl: './category-manager.scss',
})
export class CategoryManager {
  private readonly expenses = inject(ExpensesService);
  private readonly portfolios = inject(PortfolioService);

  /** First day of the month whose budgets are shown; a change applies from this month on. */
  readonly month = input.required<string>();

  protected readonly nameMax = CATEGORY_NAME_MAX;
  protected readonly monthLabel = computed(() => formatMonth(this.month()));
  protected readonly dialog = new DialogForm<CategoryForm>('Category');
  private readonly listShown = signal(false);
  protected readonly listOpen = computed(() => this.listShown() && !this.dialog.open());
  /** The budgets when the form opened. */
  private budgetsBefore: Readonly<Record<string, string>> = {};

  protected readonly rows = computed<CategoryRow[]>(() => {
    const ids = this.portfolios.scopeIds();
    return this.expenses
      .categories()
      .map((category) => ({
        id: category.id,
        category,
        name: category.name,
        kind: entryKind(category.kind),
        active: category.is_active,
        budget: budgetFor(this.expenses.budgets(), ids, category.id, this.month()),
      }))
      .sort(
        (a, b) =>
          Number(a.kind === 'income') - Number(b.kind === 'income') ||
          Number(b.active) - Number(a.active) ||
          a.name.localeCompare(b.name),
      );
  });

  protected readonly columns: Column<CategoryRow>[] = [
    { key: 'name', header: 'Category', type: 'custom' },
    { key: 'kind', header: 'Type', type: 'custom' },
    { key: 'budget', header: 'Monthly budget', type: 'custom', alignEnd: true },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];
  protected readonly kindOptions: { label: string; value: EntryKind }[] = [
    { label: 'Expense', value: 'expense' },
    { label: 'Income', value: 'income' },
  ];

  /** One budget field per portfolio in scope. */
  protected readonly budgetFields = computed(() => {
    const scope = new Set(this.portfolios.scopeIds());
    const inScope = this.portfolios.portfolios().filter((p) => scope.has(p.id));
    return inScope.map((p) => ({
      id: p.id,
      label: inScope.length > 1 ? `Monthly budget for ${p.name} (₹)` : 'Monthly budget (₹)',
    }));
  });
  /** Later changes to this category's budgets, which this one does not replace. */
  protected readonly nextChange = computed(() => {
    const scope = new Set(this.portfolios.scopeIds());
    const later = this.expenses
      .budgets()
      .filter(
        (b) =>
          b.category_id === this.dialog.editingId() &&
          scope.has(b.portfolio_id) &&
          b.from_month > this.month(),
      )
      .map((b) => b.from_month)
      .sort((a, b) => a.localeCompare(b));
    return later.length ? formatMonth(later[0]) : null;
  });
  protected readonly budgetHelp = computed(() => {
    const next = this.nextChange();
    const until = next ? `, until the change already set for ${next}` : ' on';
    return `Applies from ${this.monthLabel()}${until}. Earlier months keep their budget. Leave it empty for no budget.`;
  });

  constructor() {
    closeOnBack(this.listOpen, () => {
      this.closeList();
      return true;
    });
  }

  showList(): void {
    this.listShown.set(true);
  }

  protected closeList(): void {
    this.listShown.set(false);
  }

  add(): void {
    this.budgetsBefore = {};
    this.dialog.show(emptyCategoryForm());
  }

  edit(category: ExpenseCategory): void {
    const form = categoryFormFrom(
      category,
      this.expenses.budgets(),
      this.portfolios.scopeIds(),
      this.month(),
    );
    this.budgetsBefore = form.budgets;
    this.dialog.show(form, category.id);
  }

  protected setBudget(portfolioId: string, text: string): void {
    this.dialog.set('budgets', { ...this.dialog.form().budgets, [portfolioId]: text });
  }

  /** The message of one budget field, once Save has found a problem. */
  protected budgetFieldError(portfolioId: string): string | undefined {
    if (!this.dialog.errors().budgets) return undefined;
    return budgetError(this.dialog.form().budgets[portfolioId]);
  }

  protected save(): void {
    const month = this.month();
    void this.dialog.submit(
      (form) => validateCategoryForm(form, this.budgetsBefore, month),
      ({ category, budgets }, id) => this.expenses.saveCategory(category, budgets, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.expenses.removeCategory(id));
  }
}
