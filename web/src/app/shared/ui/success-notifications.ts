import { Injectable } from '@angular/core';
import { MessageService } from '@openng/optimus-ui/api';

/** Success feedback for committed user actions, displayed by the authenticated shell. */
@Injectable({ providedIn: 'root' })
export class SuccessNotifications extends MessageService {
  show(summary: string): void {
    this.add({ severity: 'success', summary, closable: true });
  }
}
