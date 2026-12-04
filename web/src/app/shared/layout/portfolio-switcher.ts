import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { PortfolioScope, PortfolioService } from '../../core/data/portfolio.service';

interface ScopeOption {
  label: string;
  value: PortfolioScope;
}

/**
 * All, then one entry per active portfolio, in the header dropdown or the More sheet.
 */
@Component({
  selector: 'app-portfolio-switcher',
  imports: [FormsModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (inSheet()) {
      <h2 class="section-title scope-title">Portfolio</h2>
      <div class="scope-options" role="group" aria-label="Portfolio">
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
    } @else {
      <div class="scope-select">
        <label for="header-portfolio">Portfolio</label>
        <p-select
          inputId="header-portfolio"
          class="switcher-select"
          [options]="options()"
          optionLabel="label"
          optionValue="value"
          [ngModel]="portfolios.scope()"
          (ngModelChange)="select($event)"
          ariaLabel="Portfolio"
        />
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .scope-select {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 8px;
      color: var(--app-text-muted);
      font-size: 0.8125rem;
    }
    .switcher-select {
      inline-size: clamp(8rem, 24vw, 14rem);
    }
    @media (max-width: 767.98px) {
      .switcher-select {
        inline-size: 100%;
      }
    }
    .scope-title {
      margin-block-end: 8px;
    }
    .scope-options {
      display: grid;
      gap: 8px;
    }
    .scope-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      inline-size: 100%;
      min-block-size: 44px;
      padding: 8px 12px;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-control);
      background: transparent;
      color: var(--app-text);
      font: 500 14px / 1.4 var(--app-font-sans);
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
  readonly inSheet = input(false);
  readonly scopeSelected = output();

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
