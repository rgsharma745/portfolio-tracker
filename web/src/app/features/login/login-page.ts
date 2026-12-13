import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

type Status = 'idle' | 'sending' | 'sent' | 'error';
type CodeStatus = 'idle' | 'checking' | 'wrong';

/** Email magic-link sign-in. No sign-up: only the owner's account exists. */
@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule, MessageModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="login">
      <section class="login-card">
        <header class="login-heading">
          <span class="brand-mark" aria-hidden="true">₹</span>
          <h1 class="login-title">Portfolio Tracker</h1>
        </header>

        @if (status() === 'sent') {
          <div role="status" class="flex flex-col gap-2">
            <p class="login-text"><strong>Check your email.</strong></p>
            <p class="login-text">
              If {{ email.value }} is registered, a sign-in link is on its way. It works once and
              expires in an hour.
            </p>
          </div>
          <form class="flex flex-col gap-3" [formGroup]="codeForm" (ngSubmit)="verify()" novalidate>
            <label for="code" class="field-label">Or enter the code from the email</label>
            <input
              pInputText
              id="code"
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="10"
              [formControl]="code"
              [attr.aria-invalid]="codeStatus() === 'wrong'"
              aria-describedby="code-help"
            />
            <small id="code-help" [class]="codeStatus() === 'wrong' ? 'app-down' : 'muted'">
              {{
                codeStatus() === 'wrong'
                  ? 'That code is wrong or has expired.'
                  : 'Use the code when the link opens in a different browser, such as the app on your home screen.'
              }}
            </small>
            <button pButton type="submit" [disabled]="codeStatus() === 'checking'">
              {{ codeStatus() === 'checking' ? 'Checking…' : 'Sign in with code' }}
            </button>
          </form>
          <button pButton type="button" text (click)="status.set('idle')">
            Use a different email
          </button>
        } @else {
          <p class="login-text">Sign in with a one-time link sent to your email.</p>
          <form class="flex flex-col gap-3" [formGroup]="form" (ngSubmit)="submit()" novalidate>
            <label for="email" class="field-label">Email</label>
            <input
              pInputText
              id="email"
              type="email"
              autocomplete="email"
              inputmode="email"
              [formControl]="email"
              [attr.aria-invalid]="showInvalid()"
              aria-describedby="email-error"
            />
            @if (showInvalid()) {
              <small id="email-error" class="app-down">Enter a valid email address.</small>
            }
            @if (status() === 'error') {
              <p-message severity="error"
                >Could not send the link. Try again in a minute.</p-message
              >
            }
            <button pButton type="submit" [disabled]="status() === 'sending'">
              {{ status() === 'sending' ? 'Sending…' : 'Email me a sign-in link' }}
            </button>
          </form>
        }
      </section>
    </main>
  `,
  styles: `
    .login {
      display: grid;
      place-items: center;
      min-height: 100dvh;
      padding: 16px;
    }
    .login-card {
      display: flex;
      flex-direction: column;
      gap: 20px;
      width: 100%;
      max-width: 29rem;
      padding: clamp(24px, 6vw, 48px);
      border: 4px solid transparent;
      border-radius: 2.5rem;
      background:
        linear-gradient(var(--app-bg), var(--app-bg)) padding-box,
        linear-gradient(var(--p-primary-color), transparent 36%) border-box;
    }
    .login-heading {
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
    .login-title {
      margin: 0;
      font-size: 28px;
      font-weight: 500;
      line-height: 1.2;
    }
    .login-text {
      margin: 0;
      overflow-wrap: anywhere;
      color: var(--app-text-body);
    }
    .login-card :is(input, button) {
      min-block-size: 44px;
    }
    .field-label {
      font-size: 14px;
      font-weight: 600;
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly email = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.email],
  });
  protected readonly form = new FormGroup({ email: this.email });
  protected readonly code = new FormControl('', { nonNullable: true });
  protected readonly codeForm = new FormGroup({ code: this.code });
  protected readonly codeStatus = signal<CodeStatus>('idle');
  protected readonly status = signal<Status>('idle');
  protected readonly submitted = signal(false);

  protected showInvalid(): boolean {
    return this.submitted() && this.email.invalid;
  }

  protected async submit(): Promise<void> {
    this.submitted.set(true);
    if (this.email.invalid) return;
    this.status.set('sending');
    try {
      await this.auth.sendMagicLink(this.email.value.trim());
      this.status.set('sent');
    } catch {
      this.status.set('error');
    }
  }

  protected async verify(): Promise<void> {
    const code = this.code.value.replace(/\D/g, '');
    // Supabase codes are 6 to 10 digits (Auth › Providers › Email › OTP length).
    if (code.length < 6 || code.length > 10) {
      this.codeStatus.set('wrong');
      return;
    }
    this.codeStatus.set('checking');
    try {
      await this.auth.verifyCode(this.email.value.trim(), code);
      await this.router.navigateByUrl('/');
    } catch {
      this.codeStatus.set('wrong');
    }
  }
}
