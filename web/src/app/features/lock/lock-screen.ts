import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { AppLockService, PIN_LENGTH } from '../../core/auth/app-lock.service';

/**
 * Covers the whole app while it is locked. A native modal dialog: it sits above every Optimus UI
 * overlay and makes the page behind it inert, so open forms keep their unsaved input.
 */
@Component({
  selector: 'app-lock-screen',
  // Keep Esc and typing from reaching document listeners of a dialog open behind the lock.
  host: { '(keydown)': '$event.stopPropagation()' },
  imports: [ButtonModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      closedby="none"
      aria-labelledby="lock-title"
      (cancel)="$event.preventDefault()"
      (close)="reopen()"
    >
      @if (lock.locked()) {
        <div class="lock-card">
          <header class="lock-heading">
            <span class="brand-mark" aria-hidden="true">₹</span>
            <h1 id="lock-title">Portfolio Tracker is locked</h1>
          </header>
          @if (lock.attemptsLeft() > 0) {
            @if (lock.biometricEnabled()) {
              <button pButton type="button" autofocus [disabled]="busy()" (click)="useBiometric()">
                Unlock with Face ID or fingerprint
              </button>
            }
            <form class="flex flex-col gap-3" (submit)="submit($event)" novalidate>
              <label for="lock-pin" class="pin-label">Enter your PIN</label>
              <input
                #pinInput
                pInputText
                id="lock-pin"
                type="password"
                inputmode="numeric"
                autocomplete="off"
                [attr.autofocus]="lock.biometricEnabled() ? null : ''"
                [attr.maxlength]="pinLength"
                [value]="pin()"
                [readOnly]="busy()"
                [attr.aria-invalid]="message() ? true : null"
                aria-describedby="lock-message"
                (input)="type(pinInput)"
              />
              <p id="lock-message" class="field-error" role="alert">{{ message() }}</p>
              <button
                pButton
                type="submit"
                [severity]="lock.biometricEnabled() ? 'secondary' : undefined"
                [disabled]="busy()"
              >
                {{ busy() ? 'Checking…' : 'Unlock' }}
              </button>
            </form>
          } @else {
            <p class="lock-text">Too many wrong PINs. Sign in again with your email.</p>
          }
          <div class="forgot">
            <button pButton type="button" text [disabled]="busy()" (click)="forgot()">
              {{ lock.attemptsLeft() > 0 ? 'Forgot PIN? Sign out' : 'Sign out' }}
            </button>
            <p class="field-help">Signing out removes this PIN. Set a new one in Settings.</p>
          </div>
        </div>
      }
    </dialog>
  `,
  styles: `
    dialog {
      width: 100%;
      max-width: none;
      height: 100dvh;
      max-height: none;
      margin: 0;
      padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));
      border: 0;
      background: var(--app-canvas);
      color: var(--app-text);
      overscroll-behavior: contain;
    }
    dialog[open] {
      display: grid;
      place-items: center;
    }
    dialog::backdrop {
      background: var(--app-canvas);
      overflow: hidden;
      overscroll-behavior: contain;
    }
    .lock-card {
      display: flex;
      flex-direction: column;
      gap: 20px;
      width: 100%;
      max-width: 24rem;
      padding: 24px;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-panel);
      background: var(--app-bg);
    }
    .lock-heading {
      display: grid;
      justify-items: center;
      gap: 12px;
      text-align: center;
    }
    .brand-mark {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: var(--app-radius-control);
      background: var(--p-primary-color);
      color: var(--p-primary-contrast-color);
      font-size: 18px;
      font-weight: 600;
    }
    h1 {
      margin: 0;
      font-size: var(--app-size-title);
      font-weight: var(--app-weight-medium);
      line-height: 1.2;
    }
    .pin-label {
      font-size: var(--app-size-label);
      font-weight: var(--app-weight-semibold);
    }
    #lock-pin {
      font-size: 1.5rem;
      letter-spacing: 0.4em;
      text-align: center;
    }
    .lock-text {
      margin: 0;
      color: var(--app-text-body);
    }
    .forgot {
      display: grid;
      justify-items: center;
      gap: 4px;
      text-align: center;
    }
    .lock-card :is(input, button) {
      min-block-size: 44px;
    }
  `,
})
export class LockScreen {
  protected readonly lock = inject(AppLockService);
  protected readonly pinLength = PIN_LENGTH;
  protected readonly pin = signal('');
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly pinInput = viewChild<ElementRef<HTMLInputElement>>('pinInput');

  constructor() {
    afterRenderEffect(() => {
      const dialog = this.dialog().nativeElement;
      if (this.lock.locked()) {
        if (!dialog.open) dialog.showModal();
      } else if (dialog.open) {
        dialog.close();
        this.pin.set('');
        this.message.set('');
      }
    });
  }

  /** Some browsers close a modal on a second Esc or back gesture whatever the page says. */
  protected reopen(): void {
    const dialog = this.dialog().nativeElement;
    if (this.lock.locked() && !dialog.open) dialog.showModal();
  }

  protected type(input: HTMLInputElement): void {
    const digits = input.value.replaceAll(/\D/g, '').slice(0, PIN_LENGTH);
    input.value = digits;
    this.pin.set(digits);
    if (digits.length === PIN_LENGTH) void this.unlock();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    void this.unlock();
  }

  protected async useBiometric(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    const ok = await this.lock.unlockWithBiometric();
    this.busy.set(false);
    if (!ok) this.message.set('Your device did not confirm it was you. Try again or use your PIN.');
  }

  protected async forgot(): Promise<void> {
    this.busy.set(true);
    try {
      await this.lock.forgotPin();
    } finally {
      this.busy.set(false);
    }
  }

  private async unlock(): Promise<void> {
    if (this.busy()) return;
    if (this.pin().length !== PIN_LENGTH) {
      this.message.set(`Enter all ${PIN_LENGTH} digits.`);
      return;
    }
    this.busy.set(true);
    this.message.set('');
    try {
      if ((await this.lock.unlockWithPin(this.pin())) === 'wrong') {
        const left = this.lock.attemptsLeft();
        this.message.set(
          `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left before you are signed out.`,
        );
      }
    } catch {
      this.message.set('Could not check the PIN. Try again.');
    } finally {
      this.pin.set('');
      this.busy.set(false);
      this.pinInput()?.nativeElement.focus();
    }
  }
}
