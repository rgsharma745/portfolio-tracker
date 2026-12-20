import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import {
  AppLockService,
  LOCK_MINUTES,
  MAX_PIN_ATTEMPTS,
  PIN_LENGTH,
} from '../../core/auth/app-lock.service';
import { PlatformVerifier } from '../../core/auth/platform-verifier';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { LockAction, PinForm, validatePinForm } from './settings-calc';

const HEADERS: Record<LockAction, string> = {
  on: 'Turn on app lock',
  change: 'Change PIN',
  off: 'Turn off app lock',
};
const SAVE_LABELS: Record<LockAction, string> = {
  on: 'Turn on',
  change: 'Change PIN',
  off: 'Turn off',
};
const DONE: Record<LockAction, string> = {
  on: 'App lock turned on',
  change: 'PIN changed',
  off: 'App lock turned off',
};

/** Settings › App lock: PIN, Face ID or fingerprint, and the idle time, for this device. */
@Component({
  selector: 'app-lock-section',
  imports: [FormsModule, ButtonModule, InputTextModule, SelectModule, EditDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-card flex flex-col gap-3" aria-labelledby="app-lock-title">
      <div>
        <h2 class="section-title" id="app-lock-title">App lock</h2>
        <p class="section-hint">
          Ask for a PIN, Face ID or fingerprint after a time without activity. Applies to this
          browser only.
        </p>
      </div>
      @if (lock.enabled()) {
        <div class="field">
          <label id="lock-minutes-label" for="lock-minutes">Lock after</label>
          <p-select
            inputId="lock-minutes"
            ariaLabelledBy="lock-minutes-label"
            [options]="minuteOptions"
            optionLabel="label"
            optionValue="value"
            [ngModel]="lock.minutes()"
            (ngModelChange)="lock.setMinutes($event)"
          />
        </div>
        @if (lock.biometricEnabled()) {
          <button pButton type="button" severity="secondary" (click)="removeBiometric()">
            Turn off Face ID or fingerprint
          </button>
        } @else if (biometricAvailable()) {
          <button
            pButton
            type="button"
            severity="secondary"
            [disabled]="registering()"
            (click)="addBiometric()"
          >
            {{ registering() ? 'Waiting for your device…' : 'Use Face ID or fingerprint' }}
          </button>
        }
        @if (biometricError()) {
          <p class="field-error" role="alert">
            Your device did not set this up. Your PIN still works.
          </p>
        }
        <div class="lock-actions">
          <button pButton type="button" (click)="lock.lock()">
            <i class="pi pi-lock" aria-hidden="true"></i>
            Lock now
          </button>
          <button pButton type="button" severity="secondary" (click)="show('change')">
            Change PIN
          </button>
          <button pButton type="button" severity="secondary" (click)="show('off')">Turn off</button>
        </div>
      } @else {
        <div>
          <button pButton type="button" severity="secondary" (click)="show('on')">
            <i class="pi pi-lock" aria-hidden="true"></i>
            Turn on app lock
          </button>
        </div>
      }
    </section>

    <app-edit-dialog
      [visible]="dialog.open()"
      [header]="header()"
      [saveLabel]="saveLabel()"
      [busy]="dialog.busy()"
      [error]="dialog.error()"
      (save)="save()"
      (closed)="dialog.close()"
    >
      @for (field of fields(); track field.key) {
        <div class="field">
          <label [for]="'pin-' + field.key">{{ field.label }}</label>
          <input
            pInputText
            [id]="'pin-' + field.key"
            [name]="field.key"
            type="password"
            inputmode="numeric"
            autocomplete="off"
            required
            [attr.maxlength]="pinLength"
            [ngModel]="dialog.form()[field.key]"
            (ngModelChange)="dialog.set(field.key, $event)"
            [attr.aria-invalid]="dialog.errors()[field.key] ? true : null"
            [attr.aria-describedby]="
              dialog.errors()[field.key] ? 'pin-' + field.key + '-error' : null
            "
          />
          @if (dialog.errors()[field.key]; as message) {
            <p class="field-error" [id]="'pin-' + field.key + '-error'">{{ message }}</p>
          }
        </div>
      }
      @if (action() === 'on') {
        <p class="field-help">
          Choose {{ pinLength }} digits. After {{ maxAttempts }} wrong PINs you are signed out and
          sign in again by email.
        </p>
      }
    </app-edit-dialog>
  `,
  styles: `
    .lock-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    section button {
      min-block-size: 44px;
    }
  `,
})
export class AppLockSection {
  protected readonly lock = inject(AppLockService);
  private readonly notifications = inject(SuccessNotifications);

  protected readonly pinLength = PIN_LENGTH;
  protected readonly maxAttempts = MAX_PIN_ATTEMPTS;
  protected readonly minuteOptions = LOCK_MINUTES.map((value) => ({
    value,
    label: value === 1 ? '1 minute' : `${value} minutes`,
  }));
  protected readonly biometricAvailable = signal(false);
  protected readonly registering = signal(false);
  protected readonly biometricError = signal(false);

  protected readonly action = signal<LockAction>('on');
  protected readonly dialog = new DialogForm<PinForm>('App lock');
  protected readonly header = computed(() => HEADERS[this.action()]);
  protected readonly saveLabel = computed(() => SAVE_LABELS[this.action()]);
  protected readonly fields = computed(() => {
    const fields: { key: keyof PinForm; label: string }[] = [];
    if (this.action() !== 'on') fields.push({ key: 'current', label: 'Current PIN' });
    if (this.action() !== 'off') {
      fields.push({ key: 'next', label: 'New PIN' }, { key: 'confirm', label: 'Repeat new PIN' });
    }
    return fields;
  });

  constructor() {
    void inject(PlatformVerifier)
      .isAvailable()
      .then((available) => this.biometricAvailable.set(available));
  }

  protected show(action: LockAction): void {
    this.action.set(action);
    this.dialog.show({ current: '', next: '', confirm: '' });
  }

  protected async save(): Promise<void> {
    const action = this.action();
    const form = this.dialog.form();
    const errors = validatePinForm(form, action);
    this.dialog.errors.set(errors);
    if (Object.keys(errors).length) return;
    await this.dialog.run(DONE[action], () => this.apply(action, form));
  }

  private async apply(action: LockAction, form: PinForm): Promise<string | null> {
    if (action !== 'on') {
      const result = await this.lock.checkPin(form.current);
      if (result === 'wrong') return `Wrong PIN. Tries left: ${this.lock.attemptsLeft()}.`;
      if (result === 'signed-out') return 'Too many wrong PINs. Sign in again.';
    }
    if (action === 'off') {
      this.lock.disable();
      return null;
    }
    return (await this.lock.setPin(form.next))
      ? null
      : 'This browser did not save the PIN. Check that it allows site data.';
  }

  protected async addBiometric(): Promise<void> {
    this.registering.set(true);
    this.biometricError.set(false);
    const ok = await this.lock.enableBiometric();
    this.registering.set(false);
    this.biometricError.set(!ok);
    if (ok) this.notifications.show('Face ID or fingerprint turned on');
  }

  protected removeBiometric(): void {
    this.lock.disableBiometric();
    this.notifications.show('Face ID or fingerprint turned off');
  }
}
