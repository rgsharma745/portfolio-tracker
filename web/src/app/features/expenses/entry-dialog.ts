import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { EntryKind, defaultEntryDate, entryKind } from '../../core/calc/expenses';
import { ExpenseEntry, ExpensesService } from '../../core/data/expenses.service';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EntryFields } from './entry-fields';
import { EntryForm, emptyEntryForm, entryFormFrom, validateEntryForm } from './expense-forms';
import { injectExpenseOptions } from './expense-options';

/** Adds or edits one expense or income entry. */
@Component({
  selector: 'app-entry-dialog',
  imports: [EditDialog, EntryFields],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-edit-dialog
      [visible]="dialog.open()"
      [header]="title()"
      [busy]="dialog.busy()"
      [dirty]="dialog.dirty()"
      [error]="dialog.error()"
      [canDelete]="dialog.isEdit()"
      deleteQuestion="Delete this entry?"
      (save)="save()"
      (remove)="remove()"
      (closed)="dialog.close()"
    >
      <app-entry-fields [form]="dialog" idPrefix="entry" dateLabel="Date" [maxDate]="today()" />
    </app-edit-dialog>
  `,
})
export class EntryDialog {
  private readonly expenses = inject(ExpensesService);

  /** First day of the month being viewed; a new entry starts in it. */
  readonly month = input.required<string>();
  readonly today = input.required<string>();
  /** The date of the entry just saved, so the page can show its month. */
  readonly saved = output<string>();

  private readonly options = injectExpenseOptions();
  protected readonly dialog = new DialogForm<EntryForm>('Entry');

  protected readonly title = computed(() => {
    const noun = this.dialog.form().kind === 'income' ? 'income' : 'expense';
    return `${this.dialog.isEdit() ? 'Edit' : 'Add'} ${noun}`;
  });

  add(kind: EntryKind): void {
    const date = defaultEntryDate(this.month(), this.today());
    this.dialog.show(emptyEntryForm(kind, this.options.defaultPortfolio(), date));
  }

  edit(entry: ExpenseEntry): void {
    const category = this.expenses.categories().find((c) => c.id === entry.category_id);
    this.dialog.show(entryFormFrom(entry, entryKind(category?.kind ?? 'expense')), entry.id);
  }

  protected save(): void {
    void this.dialog.submit(
      (form) => validateEntryForm(form, this.today()),
      async (value, id) => {
        const error = await this.expenses.saveEntry(value, id ?? undefined);
        if (!error) this.saved.emit(value.spent_on);
        return error;
      },
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.expenses.removeEntries([id]));
  }
}
