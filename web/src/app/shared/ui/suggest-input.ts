import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoCompleteModule } from '@openng/optimus-ui/autocomplete';
import { matchSuggestions } from '../format/suggest';

/**
 * A free-text field that suggests values (Optimus UI AutoComplete, with a button that lists them
 * all). Used instead of a native `<datalist>`, which looks different in every browser.
 * Suggestions starting with the typed text come first, then those containing it.
 */
@Component({
  selector: 'app-suggest-input',
  imports: [FormsModule, AutoCompleteModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-autocomplete
      [inputId]="inputId()"
      [required]="required()"
      autocomplete="off"
      [suggestions]="suggestions()"
      (completeMethod)="query.set($event.query)"
      [dropdown]="true"
      [dropdownAriaLabel]="dropdownLabel()"
      [showEmptyMessage]="false"
      [placeholder]="placeholder()"
      [maxlength]="maxLength()"
      [ngModel]="value()"
      (ngModelChange)="valueChange.emit($event ?? '')"
      (onSelect)="committed.emit($event.value)"
      (onBlur)="committed.emit(value())"
      appendTo="body"
    />
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
    }
  `,
})
export class SuggestInput {
  /** The input's id, for the field's `<label for>`. */
  readonly inputId = input.required<string>();
  readonly required = input(false);
  readonly options = input<readonly string[]>([]);
  readonly value = input<string>('');
  readonly placeholder = input<string>('');
  readonly maxLength = input<number | null>(null);
  readonly dropdownLabel = input<string>('Show suggestions');

  /** Every change while typing or picking. */
  readonly valueChange = output<string>();
  /** A suggestion picked or the field left: the value is final (like a native `change`). */
  readonly committed = output<string>();

  protected readonly query = signal('');
  protected readonly suggestions = computed(() => matchSuggestions(this.options(), this.query()));
}
