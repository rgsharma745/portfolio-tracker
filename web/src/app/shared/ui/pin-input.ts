import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  booleanAttribute,
  computed,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';

/**
 * A masked PIN or visible email code shown as one box per digit. It is a single text field stretched over the boxes, so
 * one label names it, and paste, backspace and screen readers work as in any other field.
 * (Optimus UI InputOtp uses a field per digit and offers no id to label or describe them.)
 */
@Component({
  selector: 'app-pin-input',
  host: { '[class.email-code]': 'oneTimeCode()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <input
      #field
      [type]="oneTimeCode() ? 'text' : 'password'"
      inputmode="numeric"
      [attr.autocomplete]="oneTimeCode() ? 'one-time-code' : 'off'"
      [id]="inputId()"
      [value]="value()"
      [required]="required()"
      [readOnly]="readonly()"
      [attr.maxlength]="maxLength()"
      [attr.aria-invalid]="invalid() ? true : null"
      [attr.aria-describedby]="describedBy()"
      (input)="type(field)"
      (click)="placeCaret(field)"
      (keydown)="keepCaretAtEnd($event)"
    />
    <div class="boxes" [class.invalid]="invalid()" aria-hidden="true">
      @for (box of boxes(); track box.index) {
        <span class="box" [class.current]="box.current">
          @if (box.filled) {
            @if (oneTimeCode()) {
              {{ value()[box.index] }}
            } @else {
              <span class="dot"></span>
            }
          }
        </span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      max-width: 21rem;
    }
    :host(.email-code) {
      max-width: none;
    }
    :host(.email-code) .boxes {
      gap: 0.375rem;
      font-size: 1.25rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--app-text);
    }
    input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      font-size: 1rem;
      cursor: text;
      opacity: 0;
    }
    .boxes {
      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: 0.5rem;
    }
    .box {
      display: grid;
      place-items: center;
      height: 3rem;
      border: 1px solid var(--p-form-field-border-color);
      border-radius: var(--app-radius-control);
      background: var(--p-form-field-background);
    }
    .invalid .box {
      border-color: var(--app-down);
    }
    input:focus + .boxes .current {
      border-color: var(--p-primary-color);
      outline: 2px solid var(--p-primary-color);
      outline-offset: 1px;
    }
    .dot {
      width: 0.625rem;
      height: 0.625rem;
      border-radius: 50%;
      /* A border stays visible in forced-colors mode, where backgrounds are removed. */
      border: 0.3125rem solid var(--app-text);
    }
  `,
})
export class PinInput {
  /** The digits typed so far. */
  readonly value = model('');
  /** Id of the field, for its `<label for>`. */
  readonly inputId = input.required<string>();
  readonly length = input.required<number>();
  readonly oneTimeCode = input(false, { transform: booleanAttribute });
  // Email codes can exceed the configured eight boxes. PINs always have a fixed length.
  protected readonly maxLength = computed(() => (this.oneTimeCode() ? 10 : this.length()));
  readonly describedBy = input<string | null>(null);
  readonly invalid = input(false);
  readonly readonly = input(false);
  readonly required = input(false, { transform: booleanAttribute });
  /** All digits are in. */
  readonly completed = output();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected readonly boxes = computed(() => {
    const typed = this.value().length;
    const length = Math.max(this.length(), typed);
    return Array.from({ length }, (_, index) => ({
      index,
      filled: index < typed,
      current: index === Math.min(typed, length - 1),
    }));
  });

  focus(): void {
    this.field().nativeElement.focus();
  }

  protected type(field: HTMLInputElement): void {
    const digits = field.value.replaceAll(/\D/g, '').slice(0, this.maxLength());
    // Written back here too: a rejected letter leaves the value, and so its binding, unchanged.
    field.value = digits;
    if (digits === this.value()) return;
    this.value.set(digits);
    if (digits.length === this.length()) this.completed.emit();
  }

  /** The caret is not drawn: keep it after the last digit, or select a full PIN to retype it. */
  protected placeCaret(field: HTMLInputElement): void {
    const end = field.value.length;
    field.setSelectionRange(end >= this.length() ? 0 : end, end);
  }

  protected keepCaretAtEnd(event: KeyboardEvent): void {
    if (['ArrowLeft', 'ArrowUp', 'Home'].includes(event.key)) event.preventDefault();
  }
}
