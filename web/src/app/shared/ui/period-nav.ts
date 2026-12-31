import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';

/** Previous and next buttons around the month or year a page shows. */
@Component({
  selector: 'app-period-nav',
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset [attr.aria-label]="unit() === 'month' ? 'Month' : 'Year'">
      <button
        pButton
        type="button"
        iconOnly
        rounded
        text
        severity="secondary"
        [attr.aria-label]="'Previous ' + unit()"
        [disabled]="atStart()"
        (click)="step.emit(-1)"
      >
        <i class="pi pi-chevron-left" aria-hidden="true"></i>
      </button>
      <h2 aria-live="polite">{{ label() }}</h2>
      <button
        pButton
        type="button"
        iconOnly
        rounded
        text
        severity="secondary"
        [attr.aria-label]="'Next ' + unit()"
        [disabled]="atEnd()"
        (click)="step.emit(1)"
      >
        <i class="pi pi-chevron-right" aria-hidden="true"></i>
      </button>
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
    fieldset {
      display: flex;
      align-items: center;
      margin: 0;
      padding: 0;
      min-inline-size: 0;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-control);
    }
    button {
      width: 2.75rem;
      height: 2.75rem;
    }
    h2 {
      width: 9rem;
      margin: 0;
      font-size: var(--app-size-body);
      font-weight: var(--app-weight-semibold);
      text-align: center;
    }
    @media (width < 768px) {
      :host {
        flex: 1;
      }
      h2 {
        flex: 1;
        width: auto;
      }
    }
  `,
})
export class PeriodNav {
  readonly unit = input.required<'month' | 'year'>();
  /** The month or year shown, e.g. "January 2027". */
  readonly label = input.required<string>();
  readonly atStart = input(false);
  readonly atEnd = input(false);
  /** -1 for the previous period, 1 for the next. */
  readonly step = output<1 | -1>();
}
