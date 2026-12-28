import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { localIsoDate } from '../../core/calc/common';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { PaymentForm } from './payment-form';

/** The date and amount of one premium payment, in Mark paid and in Add or Edit payment. */
@Component({
  selector: 'app-payment-fields',
  imports: [DateInput, FormsModule, InputTextModule],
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
        <label [for]="idPrefix() + '-date'">Paid on</label>
        <app-date-input
          [inputId]="idPrefix() + '-date'"
          [required]="true"
          [maxDate]="today"
          [value]="form().form().paidOn"
          (valueChange)="form().set('paidOn', $event)"
        />
        @if (form().errors().paidOn; as e) {
          <p class="field-error">{{ e }}</p>
        }
      </div>
      <div class="field">
        <label [for]="idPrefix() + '-amount'">Amount with GST (₹)</label>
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
    </div>
    @if (showDue()) {
      <div class="field">
        <label [for]="idPrefix() + '-due'">Premium due</label>
        <app-date-input
          [inputId]="idPrefix() + '-due'"
          [describedBy]="idPrefix() + '-due-help'"
          [value]="form().form().due"
          (valueChange)="form().set('due', $event)"
        />
        @if (form().errors().due; as e) {
          <p class="field-error">{{ e }}</p>
        }
        <p class="field-help" [id]="idPrefix() + '-due-help'">
          The due date of the premium this paid. If it paid for several months, pick the first.
        </p>
      </div>
    }
  `,
})
export class PaymentFields {
  readonly form = input.required<DialogForm<PaymentForm>>();
  /** Keeps the field ids unique on the page. */
  readonly idPrefix = input.required<string>();
  /** Ask which premium was paid; Mark paid already knows. */
  readonly showDue = input(false);
  protected readonly today = localIsoDate();
}
