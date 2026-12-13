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
      [attr.aria-label]="'Quote warning: ' + message()"
      [attr.aria-expanded]="warning.overlayVisible"
      (click)="warning.toggle($event); $event.stopPropagation()"
    >
      <span aria-hidden="true">!</span>
    </button>
    <p-popover
      #warning
      ariaLabel="Quote warning"
      appendTo="body"
      (onShow)="dismiss.focus()"
      (onHide)="trigger.focus({ preventScroll: true })"
    >
      <div class="warning-message">
        <span>{{ message() }}</span>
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
      inline-size: 32px;
      min-block-size: 32px;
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
      inline-size: 17px;
      block-size: 17px;
      color: var(--p-tag-warn-color);
      font-weight: 700;
      line-height: 1;
    }
    .warning-message {
      display: grid;
      justify-items: start;
      gap: 8px;
      max-inline-size: min(18rem, 70vw);
    }
    @media (max-width: 767.98px) {
      .warning-trigger {
        inline-size: 44px;
        min-block-size: 44px;
      }
    }
  `,
})
export class HoldingWarning {
  readonly message = input.required<string>();
}
