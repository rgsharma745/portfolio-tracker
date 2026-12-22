import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { PopoverModule } from '@openng/optimus-ui/popover';

@Component({
  selector: 'app-action-menu',
  imports: [ButtonModule, PopoverModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #trigger
      pButton
      type="button"
      severity="secondary"
      iconOnly
      [attr.aria-label]="label()"
      [title]="label()"
      aria-haspopup="dialog"
      [attr.aria-expanded]="actions.overlayVisible"
      (click)="actions.toggle($event)"
    >
      <i class="pi pi-ellipsis-h" aria-hidden="true"></i>
    </button>

    <p-popover #actions [ariaLabel]="label()" appendTo="body" (onShow)="focusFirst(choices)">
      <div
        #choices
        tabindex="-1"
        class="app-action-list"
        (keydown.escape)="focusActions()"
        (click)="select($event, actions)"
      >
        <ng-content />
      </div>
    </p-popover>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      margin-inline-start: auto;
    }
    button {
      min-inline-size: 2.75rem;
      min-block-size: 2.75rem;
    }
  `,
})
export class ActionMenu {
  readonly label = input.required<string>();
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  focusActions(): void {
    this.trigger().nativeElement.focus({ preventScroll: true });
  }

  protected focusFirst(list: HTMLElement): void {
    (list.querySelector<HTMLButtonElement>('button:enabled') ?? list).focus({
      preventScroll: true,
    });
  }

  protected select(event: MouseEvent, panel: { hide(): void }): void {
    if (event.target instanceof Element && event.target.closest('button:enabled')) {
      panel.hide();
      this.focusActions();
    }
  }
}
