import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { retryAdvice } from '../../core/data/connection';

@Component({
  selector: 'app-error-state',
  imports: [ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-card state" role="alert">
      <i class="pi pi-exclamation-triangle state-icon app-down" aria-hidden="true"></i>
      <h2 class="state-title">{{ title() }}</h2>
      <p class="state-message">{{ advice() }}</p>
      <button pButton type="button" severity="secondary" (click)="retry.emit()">Try again</button>
    </section>
  `,
  styleUrl: './state.scss',
})
export class ErrorState {
  readonly title = input('Something went wrong');
  /** Defaults to what went wrong: no connection, or a problem on the server. */
  readonly message = input<string>();
  readonly retry = output();
  protected readonly advice = computed(() => this.message() ?? retryAdvice());
}
