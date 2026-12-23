import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { PORTFOLIO_NAME_MAX, PortfolioService } from '../../core/data/portfolio.service';
import { retryAdvice } from '../../core/data/connection';

/** First run: shown instead of any page until the owner has at least one portfolio. */
@Component({
  selector: 'app-welcome',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-card welcome">
      <h2 class="welcome-title">Create your first portfolio</h2>
      <p class="welcome-text">
        Name this portfolio for the person whose balances it tracks. You can manage portfolios in
        Settings.
      </p>
      <form class="welcome-form" [formGroup]="form" (ngSubmit)="create()" novalidate>
        <label for="portfolio-name" class="field-label">Portfolio name</label>
        <input
          pInputText
          id="portfolio-name"
          required
          [formControl]="name"
          [maxlength]="maxLength"
          autocomplete="off"
          [attr.aria-invalid]="!!error()"
          aria-describedby="portfolio-name-error"
        />
        @if (error(); as message) {
          <small id="portfolio-name-error" class="app-down">{{ message }}</small>
        }
        <button pButton type="submit" [disabled]="saving()">
          {{ saving() ? 'Creating…' : 'Create portfolio' }}
        </button>
      </form>
    </section>
  `,
  styles: `
    .welcome {
      display: flex;
      flex-direction: column;
      gap: 1rem;
      max-width: 30rem;
      margin: 1.5rem auto 0;
      padding: 1.5rem;
    }
    .welcome-title {
      margin: 0;
      font-size: 1.5rem;
      font-weight: 500;
      line-height: 1.2;
    }
    .welcome-text {
      margin: 0;
      color: var(--app-text-body);
    }
    .welcome-form {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-top: 0.5rem;
    }
    .welcome-form :is(input, button) {
      min-block-size: 2.75rem;
    }
  `,
})
export class Welcome {
  private readonly notifications = inject(SuccessNotifications);
  private readonly portfolios = inject(PortfolioService);

  protected readonly maxLength = PORTFOLIO_NAME_MAX;
  protected readonly name = new FormControl('Me', { nonNullable: true });
  protected readonly form = new FormGroup({ name: this.name });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async create(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const error = await this.portfolios.create(this.name.value);
      this.error.set(error);
      if (error === null) this.notifications.show('Portfolio added');
    } catch {
      this.error.set(`Could not add the portfolio. ${retryAdvice()}`);
    } finally {
      this.saving.set(false);
    }
  }
}
