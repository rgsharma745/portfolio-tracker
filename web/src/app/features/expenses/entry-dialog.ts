import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { EntryKind, defaultEntryDate, entryKind } from '../../core/calc/expenses';
import { ExpenseEntry, ExpensesService } from '../../core/data/expenses.service';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import {
  EntryForm,
  NOTE_MAX,
  emptyEntryForm,
  entryFormFrom,
  validateEntryForm,
} from './expense-forms';
import { injectExpenseOptions } from './expense-options';

/** Adds or edits one expense or income entry. */
@Component({
  selector: 'app-entry-dialog',
  imports: [DateInput, EditDialog, FormsModule, InputTextModule, SelectModule],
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
      <div class="form-row">
        <div class="field">
          <label for="entry-amount">Amount (₹)</label>
          <input
            pInputText
            id="entry-amount"
            required
            inputmode="decimal"
            autocomplete="off"
            [ngModel]="dialog.form().amount"
            (ngModelChange)="dialog.set('amount', $event)"
          />
          @if (dialog.errors().amount; as e) {
            <p class="field-error">{{ e }}</p>
          }
        </div>
        <div class="field">
          <label for="entry-date">Date</label>
          <app-date-input
            inputId="entry-date"
            [required]="true"
            [maxDate]="today()"
            [value]="dialog.form().date"
            (valueChange)="dialog.set('date', $event)"
          />
          @if (dialog.errors().date; as e) {
            <p class="field-error">{{ e }}</p>
          }
        </div>
      </div>
      <div class="field">
        <label for="entry-category">Category</label>
        <p-select
          inputId="entry-category"
          [required]="true"
          [options]="categoryOptions()"
          optionLabel="label"
          optionValue="value"
          placeholder="Choose"
          emptyMessage="No categories yet"
          [ngModel]="dialog.form().categoryId || null"
          (ngModelChange)="dialog.set('categoryId', $event ?? '')"
          appendTo="body"
        />
        @if (!categoryOptions().length) {
          <p class="field-help">Add one first: choose Categories and budgets in the ⋯ menu.</p>
        }
        @if (dialog.errors().categoryId; as e) {
          <p class="field-error">{{ e }}</p>
        }
      </div>
      @if (dialog.form().kind === 'expense') {
        <div class="field">
          <label for="entry-paid-by">Paid by</label>
          <p-select
            inputId="entry-paid-by"
            [options]="paidByOptions()"
            optionLabel="label"
            optionValue="value"
            [ngModel]="dialog.form().paidBy"
            (ngModelChange)="dialog.set('paidBy', $event)"
            appendTo="body"
          />
        </div>
      }
      <div class="field">
        <label for="entry-note">Note</label>
        <input
          pInputText
          id="entry-note"
          autocomplete="off"
          [maxlength]="noteMax"
          [ngModel]="dialog.form().note"
          (ngModelChange)="dialog.set('note', $event)"
        />
        @if (dialog.errors().note; as e) {
          <p class="field-error">{{ e }}</p>
        }
      </div>
      <div class="field">
        <label for="entry-portfolio">Portfolio</label>
        <p-select
          inputId="entry-portfolio"
          [required]="true"
          [options]="options.portfolioOptions()"
          optionLabel="label"
          optionValue="value"
          [disabled]="dialog.isEdit()"
          [ngModel]="dialog.form().portfolioId"
          (ngModelChange)="dialog.set('portfolioId', $event)"
          appendTo="body"
        />
        @if (dialog.errors().portfolioId; as e) {
          <p class="field-error">{{ e }}</p>
        }
      </div>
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

  protected readonly noteMax = NOTE_MAX;
  protected readonly options = injectExpenseOptions();
  protected readonly dialog = new DialogForm<EntryForm>('Entry');

  protected readonly title = computed(() => {
    const noun = this.dialog.form().kind === 'income' ? 'income' : 'expense';
    return `${this.dialog.isEdit() ? 'Edit' : 'Add'} ${noun}`;
  });
  protected readonly categoryOptions = computed(() =>
    this.options.categories(this.dialog.form().kind, this.dialog.form().categoryId),
  );
  protected readonly paidByOptions = computed(() => this.options.paidBy(this.dialog.form().paidBy));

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
