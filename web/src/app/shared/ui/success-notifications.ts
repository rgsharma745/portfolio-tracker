import { Injectable } from '@angular/core';
import { MessageService, ToastMessageOptions } from '@openng/optimus-ui/api';

/** Puts a change back; returns an error message, or null when it worked. */
export type UndoAction = () => Promise<string | null>;

/** Long enough to read the message and reach Undo. */
const UNDO_LIFE_MS = 10_000;

/** Success feedback for committed user actions, displayed by the authenticated shell. */
@Injectable({ providedIn: 'root' })
export class SuccessNotifications extends MessageService {
  /** `undo` adds an Undo button. Only offer it for changes that can also be reversed elsewhere. */
  show(summary: string, undo?: UndoAction): void {
    this.add({
      severity: 'success',
      summary,
      closable: true,
      ...(undo ? { life: UNDO_LIFE_MS, data: { undo } } : {}),
    });
  }

  /** The caller closes the message the undo came from. */
  async undo(message: ToastMessageOptions): Promise<void> {
    const action = message.data?.undo as UndoAction | undefined;
    if (!action) return;
    let error: string | null;
    try {
      error = await action();
    } catch {
      error = 'Try again from the page.';
    }
    if (error) {
      this.add({
        severity: 'error',
        summary: 'Could not undo the change',
        detail: error,
        closable: true,
        life: UNDO_LIFE_MS,
      });
    } else {
      this.show('Change undone');
    }
  }
}
