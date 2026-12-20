import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  effect,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoFocus } from '@openng/optimus-ui/autofocus';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { DomHandler } from '@openng/optimus-ui/dom';
import { MessageModule } from '@openng/optimus-ui/message';

let nextId = 0;

/**
 * Add/edit dialog chrome shared by every feature: the form fields are projected, and the
 * footer has Save, Cancel and (when editing) Delete with a confirmation step. Full-screen
 * sheet on mobile (`.app-dialog`).
 */
@Component({
  selector: 'app-edit-dialog',
  host: { '(document:keydown.escape)': 'closeConfirmationOnEscape($event)' },
  imports: [AutoFocus, FormsModule, ButtonModule, DialogModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [focusOnShow]="false"
      (onShow)="focusOnOpen()"
      [draggable]="false"
      [header]="header()"
      [closable]="!dismissDisabled()"
      [closeOnEscape]="!dismissDisabled()"
      closeAriaLabel="Close"
      [styleClass]="wide() ? 'app-dialog app-dialog-wide' : 'app-dialog'"
      (onHide)="restoreFocus()"
    >
      <form [id]="formId" class="form-grid" (ngSubmit)="save.emit()" novalidate>
        <ng-content />
        @if (error(); as message) {
          <p-message severity="error">{{ message }}</p-message>
        }
      </form>
      <ng-template #footer>
        @if (confirming()) {
          <div class="dialog-actions" role="group" aria-label="Confirm delete">
            <span class="confirm-text">{{ deleteQuestion() }}</span>
            <button
              pButton
              type="button"
              severity="secondary"
              [pAutoFocus]="true"
              [disabled]="busy()"
              (click)="confirming.set(false)"
            >
              Keep
            </button>
            <button
              pButton
              type="button"
              severity="danger"
              [disabled]="busy()"
              (click)="remove.emit()"
            >
              Delete
            </button>
          </div>
        } @else {
          <div class="dialog-actions">
            @if (canDelete()) {
              <button
                pButton
                type="button"
                text
                severity="danger"
                class="delete"
                [disabled]="busy()"
                (click)="confirming.set(true)"
              >
                <i class="pi pi-trash" aria-hidden="true"></i>
                Delete
              </button>
            }
            <button
              pButton
              type="button"
              severity="secondary"
              [disabled]="dismissDisabled()"
              (click)="closed.emit()"
            >
              Cancel
            </button>
            <button pButton type="submit" [attr.form]="formId" [disabled]="busy()">
              {{ busy() ? 'Saving…' : saveLabel() }}
            </button>
          </div>
        }
      </ng-template>
    </p-dialog>
  `,
  styles: `
    .dialog-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
      width: 100%;
    }
    .delete {
      margin-inline-end: auto;
    }
    .confirm-text {
      margin-inline-end: auto;
      font-weight: 600;
    }
  `,
})
export class EditDialog {
  readonly visible = input.required<boolean>();
  readonly header = input.required<string>();
  readonly busy = input(false);
  readonly wide = input(false);
  readonly dismissDisabled = input(false);
  readonly error = input<string | null>(null);
  /** Show Delete (when editing an existing row). */
  readonly canDelete = input(false);
  readonly deleteQuestion = input('Delete this permanently?');
  readonly deleteTarget = input<string | null>(null);
  readonly saveLabel = input('Save');

  readonly save = output();
  readonly remove = output();
  readonly closed = output();
  readonly finishedClosing = output();

  protected readonly formId = `edit-form-${nextId++}`;
  protected readonly confirming = linkedSignal({
    source: () => [this.visible(), this.deleteTarget()],
    computation: () => false,
  });

  private readonly document = inject(DOCUMENT);

  protected focusOnOpen(): void {
    // Optimus schedules autofocus after onShow, which can steal focus from validation.
    const form = this.document.getElementById(this.formId);
    const dialog = form?.closest('[role="dialog"]');
    if (!this.visible() || !form || !dialog || dialog.contains(this.document.activeElement)) return;

    const first: HTMLElement | null =
      DomHandler.getFirstFocusableElement(form) ?? DomHandler.getFirstFocusableElement(dialog);
    first?.focus();
  }

  protected closeConfirmationOnEscape(event: Event): void {
    if (event.defaultPrevented || !this.visible() || !this.confirming() || this.dismissDisabled()) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    this.closed.emit();
  }

  /** The control that opened the dialog, focused again when it closes (WCAG 2.4.3). */
  private opener: HTMLElement | null = null;

  constructor() {
    effect(() => {
      if (!this.visible()) return;
      // Runs before the dialog renders and moves focus inside it.
      const active = this.document.activeElement;
      this.opener = active instanceof HTMLElement && active !== this.document.body ? active : null;
    });
  }

  protected restoreFocus(): void {
    // After a delete the opener (an Edit button in that row) may be gone.
    if (this.opener?.isConnected) this.opener.focus();
    this.opener = null;
    this.finishedClosing.emit();
  }
}
