import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  output,
  viewChild,
} from '@angular/core';
import { PortfolioScope, PortfolioService } from '../../core/data/portfolio.service';

interface ScopeOption {
  label: string;
  value: PortfolioScope;
}

/**
 * All, then one entry per active portfolio, in the portfolio sheet.
 */
@Component({
  selector: 'app-portfolio-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #optionsGroup class="scope-options" role="group" aria-label="Portfolio">
      @for (option of options(); track option.value) {
        @let active = option.value === portfolios.scope();
        <button
          type="button"
          class="scope-option"
          [attr.aria-pressed]="active"
          (click)="select(option.value)"
        >
          <span>{{ option.label }}</span>
          @if (active) {
            <i class="pi pi-check" aria-hidden="true"></i>
          }
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .scope-options {
      display: grid;
      padding-block-end: env(safe-area-inset-bottom);
      gap: 0.5rem;
    }
    .scope-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      inline-size: 100%;
      min-block-size: 2.75rem;
      padding: 0.5rem 0.75rem;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-control);
      background: transparent;
      color: var(--app-text);
      font: 500 var(--app-size-label) / 1.4 var(--app-font-sans);
      text-align: start;
      cursor: pointer;
    }
    .scope-option span {
      min-inline-size: 0;
      overflow-wrap: anywhere;
    }
    .scope-option[aria-pressed='true'] {
      border-color: var(--p-primary-color);
      background: var(--app-bg-soft);
      font-weight: 600;
    }
    .scope-option i {
      flex: none;
      color: var(--p-primary-color);
    }
    .scope-option:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
  `,
})
export class PortfolioSwitcher {
  readonly scopeSelected = output();
  private readonly optionsGroup = viewChild.required<ElementRef<HTMLElement>>('optionsGroup');

  focusSelected(): void {
    this.optionsGroup()
      .nativeElement.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
  }

  protected readonly portfolios = inject(PortfolioService);

  protected readonly options = computed<ScopeOption[]>(() => [
    { label: 'All', value: null },
    ...this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  ]);

  protected select(scope: PortfolioScope): void {
    void this.portfolios.setScope(scope);
    this.scopeSelected.emit();
  }
}
