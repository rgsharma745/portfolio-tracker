import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';

export interface QuickSelectOption<T extends string = string> {
  value: T;
  label: string;
}

/** Text buttons above a list that set every row at once. */
@Component({
  selector: 'app-quick-select',
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'group', '[attr.aria-label]': 'label()' },
  template: `
    @for (option of options(); track option.value) {
      <button
        pButton
        type="button"
        text
        size="small"
        [disabled]="disabled()"
        (click)="pick.emit(option.value)"
      >
        {{ option.label }}
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      /* Line the first and last labels up with the list's edges. */
      margin-inline: calc(-1 * var(--p-button-sm-padding-x, 0.625rem));
    }
    button {
      white-space: nowrap;
    }
    @media (width < 768px) {
      button {
        min-block-size: 2.75rem;
      }
    }
  `,
})
export class QuickSelect<T extends string = string> {
  /** Names the group for screen readers. */
  readonly label = input.required<string>();
  readonly options = input.required<readonly QuickSelectOption<T>[]>();
  readonly disabled = input(false);
  readonly pick = output<T>();
}
