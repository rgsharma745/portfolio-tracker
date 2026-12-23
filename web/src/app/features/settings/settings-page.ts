import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { AuthService } from '../../core/auth/auth.service';
import { ACCENTS, ThemeMode, ThemeService } from '../../core/theme/theme.service';
import { AppLockSection } from './app-lock-section';
import { DataCheckSection } from './data-check-section';
import { ExportSection } from './export-section';
import { JobsSection } from './jobs-section';
import { PortfoliosSection } from './portfolios-section';
import { PricesSection } from './prices-section';

/** Settings: portfolios, data check, manual prices, job runs, theme, export, app lock and account. */
@Component({
  selector: 'app-settings-page',
  imports: [
    FormsModule,
    RouterLink,
    ButtonModule,
    SelectButtonModule,
    PortfoliosSection,
    DataCheckSection,
    PricesSection,
    JobsSection,
    ExportSection,
    AppLockSection,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-stack">
      <nav class="app-card sections" aria-label="Settings sections">
        @for (section of sections; track section.id) {
          <a
            [routerLink]="[]"
            [fragment]="section.id"
            [replaceUrl]="true"
            (click)="jump(section.id)"
            >{{ section.label }}</a
          >
        }
      </nav>
      <app-portfolios-section />
      <app-data-check-section />
      <app-prices-section />
      <app-jobs-section />
      <div class="preferences">
        <section class="app-card flex flex-col gap-3">
          <h2 class="section-title" id="theme-label" tabindex="-1">Theme</h2>
          <p-selectbutton
            [options]="themeOptions"
            optionLabel="label"
            optionValue="value"
            [ngModel]="theme.mode()"
            (ngModelChange)="theme.setMode($event)"
            [allowEmpty]="false"
            ariaLabelledBy="theme-label"
          />
          <fieldset class="accent-picker">
            <legend>Accent colour</legend>
            <div class="accent-options">
              @for (accent of accents; track accent) {
                <label>
                  <input
                    type="radio"
                    name="accent"
                    [value]="accent"
                    [checked]="theme.accent() === accent"
                    (change)="theme.setAccent(accent)"
                  />
                  <span
                    class="swatch"
                    [style.background-color]="'var(--p-' + accent + '-700)'"
                    aria-hidden="true"
                  >
                    @if (theme.accent() === accent) {
                      <i class="pi pi-check"></i>
                    }
                  </span>
                  {{ accent }}
                </label>
              }
            </div>
          </fieldset>
        </section>
        <app-export-section />
        <app-lock-section />
        <section class="app-card flex flex-col gap-3">
          <h2 class="section-title">Account</h2>
          <p class="section-hint m-0 account-email">Signed in as {{ auth.user()?.email }}</p>
          <div>
            <button pButton type="button" severity="secondary" (click)="auth.signOut()">
              <i class="pi pi-sign-out" aria-hidden="true"></i>
              Sign out
            </button>
          </div>
        </section>
      </div>
    </div>
  `,
  styles: `
    .sections {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem;
      padding: 0.5rem;
      a {
        display: inline-flex;
        align-items: center;
        min-block-size: 2.75rem;
        padding-inline: 0.75rem;
        border-radius: var(--app-radius-control);
        color: var(--p-primary-color);
        font-size: var(--app-size-label);
        font-weight: var(--app-weight-medium);
        &:hover {
          background: var(--p-highlight-background);
        }
        &:focus-visible {
          outline: 2px solid var(--p-primary-color);
          outline-offset: 2px;
        }
      }
    }
    .preferences {
      display: grid;
      gap: 1rem;
    }
    .accent-picker {
      min-inline-size: 0;
      font-size: var(--app-size-label);
      font-weight: var(--app-weight-medium);
    }
    .accent-options {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
      margin-top: 0.5rem;
    }
    .accent-options label {
      position: relative;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding-inline: 0.625rem;
      min-height: 2.75rem;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-control);
      text-transform: capitalize;
      cursor: pointer;

      &:has(:checked) {
        background: var(--p-highlight-background);
        border-color: var(--p-primary-color);
      }
      &:has(:focus-visible) {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .accent-options input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      cursor: pointer;
      opacity: 0;
    }
    .swatch {
      display: grid;
      place-items: center;
      width: 1.5rem;
      height: 1.5rem;
      border-radius: 50%;
      color: white;
    }
    app-export-section,
    app-lock-section {
      display: grid;
    }
    .account-email {
      overflow-wrap: anywhere;
    }
    @media (min-width: 1280px) {
      .preferences {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class SettingsPage {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly accents = ACCENTS;
  /** Links at the top of the page; each id is on that section's heading. */
  protected readonly sections = [
    { id: 'portfolios-title', label: 'Portfolios' },
    { id: 'data-check-title', label: 'Data check' },
    { id: 'prices-title', label: 'Manual prices' },
    { id: 'jobs-title', label: 'Job runs' },
    { id: 'theme-label', label: 'Theme and account' },
  ];
  protected readonly themeOptions: { label: string; value: ThemeMode }[] = [
    { label: 'System', value: 'system' },
    { label: 'Light', value: 'light' },
    { label: 'Dark', value: 'dark' },
  ];

  protected jump(id: string): void {
    const heading = document.getElementById(id);
    heading?.focus({ preventScroll: true });
    heading?.closest('section')?.scrollIntoView();
  }
}
