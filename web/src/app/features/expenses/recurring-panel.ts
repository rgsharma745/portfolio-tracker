import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TagModule } from '@openng/optimus-ui/tag';
import { ToggleSwitchModule } from '@openng/optimus-ui/toggleswitch';
import { inPortfolios } from '../../core/calc/common';
import { EntryKind, defaultEntryDate } from '../../core/calc/expenses';
import { retryAdvice } from '../../core/data/connection';
import { ExpensesService } from '../../core/data/expenses.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMonth } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { EntryFields } from './entry-fields';
import {
  RecurringForm,
  emptyRecurringForm,
  recurringFormFrom,
  validateRecurringForm,
} from './expense-forms';
import { injectExpenseOptions } from './expense-options';
import { RecurringRow, entryFromRecurring, recurringRows } from './expense-rows';

/** Columns of the recurring list, also for the page's Sort menu. */
export const RECURRING_COLUMNS: Column<RecurringRow>[] = [
  { key: 'category', header: 'Category', type: 'custom', sortable: true },
  { key: 'date', header: 'Date', type: 'custom', sortable: true, cellClass: 'w-px' },
  { key: 'paidByLabel', header: 'Paid by', sortable: true },
  { key: 'amount', header: 'Amount', type: 'custom', sortable: true, alignEnd: true },
  { key: 'statusLabel', header: 'Status', type: 'custom', sortable: true },
  { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
];

/**
 * Recurring expenses and income: the saved items as they stand in the month shown, with Add for
 * the ones that are due. Nothing becomes an entry until the owner adds it.
 */
@Component({
  selector: 'app-recurring-panel',
  imports: [
    ButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DateInput,
    EditDialog,
    EntryFields,
    FormsModule,
    MessageModule,
    MoneyPipe,
    NgTemplateOutlet,
    SelectButtonModule,
    TagModule,
    ToggleSwitchModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './recurring-panel.html',
  styleUrl: './recurring-panel.scss',
})
export class RecurringPanel {
  private readonly expenses = inject(ExpensesService);
  private readonly portfolios = inject(PortfolioService);
  private readonly notifications = inject(SuccessNotifications);

  readonly month = input.required<string>();
  readonly today = input.required<string>();
  readonly sort = input.required<Sort>();
  readonly sortChange = output<Sort>();

  protected readonly options = injectExpenseOptions();
  protected readonly columns = RECURRING_COLUMNS;
  protected readonly monthLabel = computed(() => formatMonth(this.month()));
  protected readonly dialog = new DialogForm<RecurringForm>('Recurring item');
  /** Ids being added now, for the buttons' busy state. */
  protected readonly adding = signal<readonly string[]>([]);
  protected readonly error = signal<string | null>(null);

  protected readonly rows = computed(() =>
    sortRows(
      recurringRows(
        inPortfolios(this.expenses.recurring(), this.portfolios.scopeIds()),
        this.expenses.entries(),
        this.expenses.categories(),
        this.options.portfolioNames(),
        this.options.cardNames(),
        this.month(),
        this.today(),
      ),
      this.sort(),
    ),
  );
  protected readonly due = computed(() => this.rows().filter((row) => row.status === 'due'));

  protected readonly kindOptions: { label: string; value: EntryKind }[] = [
    { label: 'Expense', value: 'expense' },
    { label: 'Income', value: 'income' },
  ];

  add(): void {
    const date = defaultEntryDate(this.month(), this.today());
    this.dialog.show(emptyRecurringForm(this.options.defaultPortfolio(), date));
  }

  protected edit(row: RecurringRow): void {
    this.dialog.show(recurringFormFrom(row.item, row.kind), row.id);
  }

  /** Categories and ways of paying differ between expenses and income. */
  protected setKind(kind: EntryKind): void {
    this.dialog.set('kind', kind);
    this.dialog.set('categoryId', '');
    this.dialog.set('paidBy', kind === 'expense' ? 'upi' : '');
  }

  protected save(): void {
    void this.dialog.submit(validateRecurringForm, (value, id) =>
      this.expenses.saveRecurring(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.expenses.removeRecurring(id));
  }

  /** Adds the entries of these items for the month shown, all or none. */
  protected async addEntries(rows: readonly RecurringRow[]): Promise<void> {
    if (this.adding().length || !rows.length) return;
    this.adding.set(rows.map((row) => row.id));
    this.error.set(null);
    const month = this.month();
    try {
      const { error, ids } = await this.expenses.addEntries(
        rows.map((row) => entryFromRecurring(row.item, month)),
      );
      if (error) {
        this.error.set(error);
        return;
      }
      const what = rows.length === 1 ? rows[0].category : `${rows.length} entries`;
      this.notifications.show(`${what} added to ${formatMonth(month)}`, () =>
        this.expenses.removeEntries(ids),
      );
    } catch {
      this.error.set(`Could not add the entries. ${retryAdvice()}`);
    } finally {
      this.adding.set([]);
    }
  }
}
