import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeMode, ThemeService } from '../../core/theme/theme.service';
import { DataCheckSection } from './data-check-section';
import { ExportSection } from './export-section';
import { JobsSection } from './jobs-section';
import { PortfoliosSection } from './portfolios-section';
import { PricesSection } from './prices-section';

/** Settings: portfolios, data check, manual prices, job runs, theme, export and account. */
@Component({
  selector: 'app-settings-page',
  imports: [
    FormsModule,
    ButtonModule,
    SelectButtonModule,
    PortfoliosSection,
    DataCheckSection,
    PricesSection,
    JobsSection,
    ExportSection,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-stack">
      <app-portfolios-section />
      <app-data-check-section />
      <app-prices-section />
      <app-jobs-section />
      <div class="preferences">
        <section class="app-card flex flex-col gap-3">
          <h2 class="section-title" id="theme-label">Theme</h2>
          <p-selectbutton
            [options]="themeOptions"
            optionLabel="label"
            optionValue="value"
            [ngModel]="theme.mode()"
            (ngModelChange)="theme.setMode($event)"
            [allowEmpty]="false"
            ariaLabelledBy="theme-label"
          />
        </section>
        <app-export-section />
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
    .preferences {
      display: grid;
      gap: 16px;
    }
    app-export-section {
      display: grid;
    }
    .account-email {
      overflow-wrap: anywhere;
    }
    @media (min-width: 1280px) {
      .preferences {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
  `,
})
export class SettingsPage {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly themeOptions: { label: string; value: ThemeMode }[] = [
    { label: 'System', value: 'system' },
    { label: 'Light', value: 'light' },
    { label: 'Dark', value: 'dark' },
  ];
}
