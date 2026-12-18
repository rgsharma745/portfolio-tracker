import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { TabsModule } from '@openng/optimus-ui/tabs';

@Component({
  selector: 'app-card-views',
  imports: [TabsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p-tabs
      class="app-card detail-tabs report-panel"
      [scrollable]="true"
      [value]="yearly() ? 'yearly' : 'monthly'"
      (valueChange)="selectTab($event)"
    >
      <div class="list-tools">
        <p-tablist [pt]="{ tabList: { 'aria-label': 'Card bills' } }">
          <p-tab value="monthly">Monthly</p-tab>
          <p-tab value="yearly">Yearly</p-tab>
        </p-tablist>
        <ng-content select=".list-commands" />
      </div>
      <p-tabpanels>
        <p-tabpanel value="monthly"><ng-content select="[monthlyBills]" /></p-tabpanel>
        <p-tabpanel value="yearly"><ng-content select="[yearlyBills]" /></p-tabpanel>
      </p-tabpanels>
    </p-tabs>
  `,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
  `,
})
export class CardViews {
  private readonly router = inject(Router);
  readonly month = input.required<string>();
  readonly yearly = input(false);

  protected selectTab(tab: string | number | undefined): void {
    const month = this.month();
    if (tab === 'yearly') {
      void this.router.navigate(['/cards/year'], {
        queryParams: { year: month.slice(0, 4), from: month.slice(5, 7) },
      });
    } else if (tab === 'monthly') {
      void this.router.navigate(['/cards'], { queryParams: { month } });
    }
  }
}
