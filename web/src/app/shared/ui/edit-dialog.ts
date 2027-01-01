import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoFocus } from '@openng/optimus-ui/autofocus';
import { ButtonModule } from '@openng/optimus-ui/button';
import { Dialog, DialogModule } from '@openng/optimus-ui/dialog';
import { MessageModule } from '@openng/optimus-ui/message';
import { closeOnBack } from './close-on-back';
import { FocusFirst } from './focus-first.directive';

let nextId = 0;

/**
 * Add/edit dialog chrome shared by every feature: the form fields are projected, and the
 * footer has Save, Cancel and (when editing) Delete with a confirmation step. Closing a form
 * with changes (`dirty`) asks before discarding them. Full-screen sheet on mobile
 * (`.app-dialog`), closed by the browser's Back too.
 */
@Component({
  selector: 'app-edit-dialog',
  host: { '(document:keydown.escape)': 'answerPromptOnEscape($event)' },
  imports: [AutoFocus, FocusFirst, FormsModule, ButtonModule, DialogModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-dialog
      [visible]="visible()"
      (visibleChange)="$event || closeFromDialog()"
      [modal]="true"
      [focusOnShow]="false"
      [draggable]="false"
      [header]="header()"
      [closable]="!dismissDisabled()"
      [closeOnEscape]="!dismissDisabled()"
      closeAriaLabel="Close"
      [styleClass]="wide() ? 'app-dialog app-dialog-wide' : 'app-dialog'"
      (onHide)="restoreFocus()"
    >
      <!-- Created per opening, before the dialog's enter animation finishes. -->
      <ng-template #content>
        <form [id]="formId" class="form-grid" appFocusFirst (ngSubmit)="submit()" novalidate>
          <ng-content />
          @if (error(); as message) {
            <p-message severity="error">{{ message }}</p-message>
          }
        </form>
      </ng-template>
      <ng-template #footer>
        @if (prompt() === 'delete') {
          <div class="dialog-actions" role="group" aria-label="Confirm delete">
            <span class="confirm-text">{{ deleteQuestion() }}</span>
            <button
              pButton
              type="button"
              severity="secondary"
              [pAutoFocus]="true"
              [disabled]="busy()"
              (click)="prompt.set(null)"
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
        } @else if (prompt() === 'discard') {
          <div class="dialog-actions" role="group" aria-label="Confirm discard">
            <span class="confirm-text">Discard your changes?</span>
            <button
              pButton
              type="button"
              severity="secondary"
              [pAutoFocus]="true"
              (click)="keepEditing()"
            >
              Keep editing
            </button>
            <button pButton type="button" severity="danger" (click)="closed.emit()">Discard</button>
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
                (click)="prompt.set('delete')"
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
              (click)="requestClose()"
            >
              {{ cancelLabel() }}
            </button>
            <button pButton type="submit" [attr.form]="formId" [disabled]="busy()">
              {{ busy() ? busyLabel() : saveLabel() }}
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
      gap: 0.5rem;
      width: 100%;
    }
    .delete {
      margin-inline-end: auto;
    }
    .confirm-text {
      margin-inline-end: auto;
      font-weight: 600;
    }
    /* Phones: the question takes its own line, so the two buttons stay side by side. */
    @media (max-width: 767px) {
      .confirm-text {
        flex-basis: 100%;
      }
    }
  `,
})
export class EditDialog {
  readonly visible = input.required<boolean>();
  readonly header = input.required<string>();
  readonly busy = input(false);
  readonly wide = input(false);
  readonly dismissDisabled = input(false);
  /** The form holds changes that closing would lose. */
  readonly dirty = input(false);
  readonly error = input<string | null>(null);
  /** Show Delete (when editing an existing row). */
  readonly canDelete = input(false);
  readonly deleteQuestion = input('Delete this permanently?');
  readonly deleteTarget = input<string | null>(null);
  readonly saveLabel = input('Save');
  /** The save button while `busy`, for dialogs that do not save. */
  readonly busyLabel = input('Saving…');
  readonly cancelLabel = input('Cancel');

  readonly save = output();
  readonly remove = output();
  readonly closed = output();
  readonly finishedClosing = output();

  protected readonly formId = `edit-form-${nextId++}`;
  /** The question shown in place of the footer buttons. */
  protected readonly prompt = linkedSignal<unknown, 'delete' | 'discard' | null>({
    source: () => [this.visible(), this.deleteTarget()],
    computation: () => null,
  });
  private readonly dialog = viewChild.required(Dialog);

  private readonly document = inject(DOCUMENT);

  /** Closes the dialog, unless it is busy or has changes to ask about first. */
  protected requestClose(): boolean {
    if (this.dismissDisabled()) return false;
    if (this.dirty()) {
      const active = this.document.activeElement;
      this.editedField = active instanceof HTMLElement ? active : null;
      this.prompt.set('discard');
      return false;
    }
    this.closed.emit();
    return true;
  }

  /** Close button or Escape: Optimus hides the dialog itself, so show it again if it stays. */
  protected closeFromDialog(): void {
    if (!this.requestClose()) this.dialog().visible = true;
  }

  protected keepEditing(): void {
    this.prompt.set(null);
    const field = this.editedField;
    if (field?.isConnected && field.closest('form')) field.focus();
    else this.document.querySelector<HTMLElement>(`#${this.formId} input:enabled`)?.focus();
  }

  protected submit(): void {
    if (this.prompt() === 'discard') this.prompt.set(null);
    this.save.emit();
  }

  /** Escape or Back while a question shows: keep editing, or leave the delete question. */
  private answerPrompt(): boolean {
    if (this.prompt() !== 'discard') return this.requestClose();
    this.keepEditing();
    return false;
  }

  protected answerPromptOnEscape(event: Event): void {
    if (event.defaultPrevented || !this.visible() || !this.prompt() || this.dismissDisabled()) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    this.answerPrompt();
  }

  /** The field in use when the discard question appeared, focused again on Keep editing. */
  private editedField: HTMLElement | null = null;

  /** The control that opened the dialog, focused again when it closes (WCAG 2.4.3). */
  private opener: HTMLElement | null = null;

  constructor() {
    closeOnBack(this.visible, () => this.answerPrompt());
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
