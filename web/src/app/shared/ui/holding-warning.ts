import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { PopoverModule } from '@openng/optimus-ui/popover';

@Component({
  selector: 'app-holding-warning',
  imports: [ButtonModule, PopoverModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #trigger
      class="warning-trigger"
      type="button"
      aria-haspopup="dialog"
      [attr.aria-label]="label() + ': ' + message()"
      [attr.aria-expanded]="warning.overlayVisible"
      (click)="warning.toggle($event); $event.stopPropagation()"
    >
      <span aria-hidden="true">!</span>
    </button>
    <p-popover
      #warning
      [ariaLabel]="label()"
      appendTo="body"
      (onShow)="dismiss.focus()"
      (onHide)="trigger.focus({ preventScroll: true })"
    >
      <div class="warning-message">
        <span class="warning-text">{{ message() }}</span>
        <button #dismiss pButton type="button" severity="secondary" (click)="warning.hide()">
          Close
        </button>
      </div>
    </p-popover>
  `,
  styles: `
    .warning-trigger {
      display: grid;
      place-items: center;
      inline-size: 2rem;
      min-block-size: 2rem;
      border: 0;
      border-radius: var(--app-radius-control);
      background: transparent;
      color: var(--app-text-body);
      cursor: pointer;
    }
    .warning-trigger:focus-visible {
      outline: 2px solid var(--p-primary-color);
    }
    .warning-trigger span {
      display: grid;
      place-items: center;
      border: 1px solid currentColor;
      border-radius: 50%;
      inline-size: 1.0625rem;
      block-size: 1.0625rem;
      color: var(--p-tag-warn-color);
      font-weight: 700;
      line-height: 1;
    }
    .warning-message {
      display: grid;
      justify-items: start;
      gap: 0.5rem;
      max-inline-size: min(18rem, 70vw);
    }
    /* A message can have one reason per line. */
    .warning-text {
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
    @media (max-width: 767.98px) {
      .warning-trigger {
        inline-size: 2.75rem;
        min-block-size: 2.75rem;
      }
    }
  `,
})
export class HoldingWarning {
  readonly message = input.required<string>();
  /** What the warning is about, for screen readers. */
  readonly label = input('Quote warning');
}
