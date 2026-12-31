import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { FormErrors } from '../../shared/format/validation';
import { DateInput } from '../../shared/ui/date-input';
import { EntryForm, NOTE_MAX } from './expense-forms';
import { injectExpenseOptions } from './expense-options';

/** The part of `DialogForm` the fields need, for a form with at least the entry's fields. */
interface EntryFormState {
  form(): EntryForm;
  errors(): FormErrors<EntryForm>;
  isEdit(): boolean;
  set<K extends keyof EntryForm>(key: K, value: EntryForm[K]): void;
}

/** Amount, date, category, way of paying, note and portfolio, for entries and recurring items. */
@Component({
  selector: 'app-entry-fields',
  imports: [DateInput, FormsModule, InputTextModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
  `,
  template: `
    <div class="form-row">
      <div class="field">
        <label [for]="idPrefix() + '-amount'">Amount (₹)</label>
        <input
          pInputText
          [id]="idPrefix() + '-amount'"
          required
          inputmode="decimal"
          autocomplete="off"
          [ngModel]="form().form().amount"
          (ngModelChange)="form().set('amount', $event)"
          [ngModelOptions]="{ standalone: true }"
        />
        @if (form().errors().amount; as e) {
          <p class="field-error">{{ e }}</p>
        }
      </div>
      <div class="field">
        <label [for]="idPrefix() + '-date'">{{ dateLabel() }}</label>
        <app-date-input
          [inputId]="idPrefix() + '-date'"
          [required]="true"
          [maxDate]="maxDate()"
          [value]="form().form().date"
          (valueChange)="form().set('date', $event)"
        />
        @if (form().errors().date; as e) {
          <p class="field-error">{{ e }}</p>
        }
      </div>
    </div>
    <div class="field">
      <label [for]="idPrefix() + '-category'">Category</label>
      <p-select
        [inputId]="idPrefix() + '-category'"
        ariaLabel="Category"
        [required]="true"
        [options]="categoryOptions()"
        optionLabel="label"
        optionValue="value"
        placeholder="Choose"
        emptyMessage="No categories yet"
        [ngModel]="form().form().categoryId || null"
        (ngModelChange)="form().set('categoryId', $event ?? '')"
        [ngModelOptions]="{ standalone: true }"
        appendTo="body"
      />
      @if (!categoryOptions().length) {
        <p class="field-help">Add one first: choose Categories and budgets in the ⋯ menu.</p>
      }
      @if (form().errors().categoryId; as e) {
        <p class="field-error">{{ e }}</p>
      }
    </div>
    @if (form().form().kind === 'expense') {
      <div class="field">
        <label [for]="idPrefix() + '-paid-by'">Paid by</label>
        <p-select
          [inputId]="idPrefix() + '-paid-by'"
          ariaLabel="Paid by"
          [options]="paidByOptions()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="form().form().paidBy"
          (ngModelChange)="form().set('paidBy', $event)"
          [ngModelOptions]="{ standalone: true }"
          appendTo="body"
        />
      </div>
    }
    <div class="field">
      <label [for]="idPrefix() + '-note'">Note</label>
      <input
        pInputText
        [id]="idPrefix() + '-note'"
        autocomplete="off"
        [maxlength]="noteMax"
        [ngModel]="form().form().note"
        (ngModelChange)="form().set('note', $event)"
        [ngModelOptions]="{ standalone: true }"
      />
      @if (form().errors().note; as e) {
        <p class="field-error">{{ e }}</p>
      }
    </div>
    <div class="field">
      <label [for]="idPrefix() + '-portfolio'">Portfolio</label>
      <p-select
        [inputId]="idPrefix() + '-portfolio'"
        ariaLabel="Portfolio"
        [required]="true"
        [options]="options.portfolioOptions()"
        optionLabel="label"
        optionValue="value"
        [disabled]="form().isEdit()"
        [ngModel]="form().form().portfolioId"
        (ngModelChange)="form().set('portfolioId', $event)"
        [ngModelOptions]="{ standalone: true }"
        appendTo="body"
      />
      @if (form().errors().portfolioId; as e) {
        <p class="field-error">{{ e }}</p>
      }
    </div>
  `,
})
export class EntryFields {
  readonly form = input.required<EntryFormState>();
  /** Keeps the field ids unique on the page. */
  readonly idPrefix = input.required<string>();
  readonly dateLabel = input.required<string>();
  readonly maxDate = input<string | null>(null);

  protected readonly noteMax = NOTE_MAX;
  protected readonly options = injectExpenseOptions();
  protected readonly categoryOptions = computed(() =>
    this.options.categories(this.form().form().kind, this.form().form().categoryId),
  );
  protected readonly paidByOptions = computed(() => this.options.paidBy(this.form().form().paidBy));
}
