import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { localIsoDate } from '../../core/calc/common';
import { dailyHistory, HistoryRange } from '../../core/calc/history';
import { PortfolioService } from '../../core/data/portfolio.service';
import { SnapshotsService } from '../../core/data/snapshots.service';
import { formatDate } from '../../shared/format/number';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { ErrorState } from '../../shared/ui/error-state';
import { LineChart } from '../../shared/ui/line-chart';
import { ListSkeleton } from '../../shared/ui/list-skeleton';

@Component({
  selector: 'app-savings-history',
  imports: [FormsModule, MoneyPipe, SelectButtonModule, ErrorState, LineChart, ListSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (snapshots.error()) {
      <app-error-state title="Could not load savings history" (retry)="snapshots.load()" />
    } @else if (!snapshots.loaded()) {
      <app-list-skeleton [rows]="3" />
    } @else {
      <div class="history-head">
        <h2 class="section-title">Daily balances</h2>
        <span id="savings-range" class="visually-hidden">History range</span>
        <p-selectbutton
          [options]="ranges"
          [ngModel]="range()"
          (ngModelChange)="range.set($event)"
          [allowEmpty]="false"
          ariaLabelledBy="savings-range"
          size="small"
        />
      </div>
      @if (points().length < 2) {
        <p class="section-hint">
          This chart needs at least two daily snapshots in the selected range.
        </p>
      } @else {
        <app-line-chart label="Savings" [points]="points()" height="clamp(14rem, 22vw, 20rem)">
          @if (points().at(-1); as last) {
            <div class="latest">
              <strong class="app-num app-list-value">{{ last.value | money }}</strong>
              <small>Snapshot on {{ date(last.date) }}</small>
            </div>
          }
        </app-line-chart>
      }
    }
  `,
  styles: `
    app-line-chart {
      display: block;
      overflow-x: clip;
    }
    .latest {
      display: grid;
      gap: 4px;
      margin-inline-end: auto;
      overflow-wrap: anywhere;
      small {
        font-size: var(--app-size-support);
        color: var(--app-text-body);
      }
    }
    @media (width < 768px) {
      .history-head p-selectbutton {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: minmax(0, 1fr);
        inline-size: 100%;
      }
    }
    .history-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      margin-block: 4px 12px;
    }
  `,
})
export class SavingsHistory {
  protected readonly date = formatDate;
  protected readonly snapshots = inject(SnapshotsService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly ranges: HistoryRange[] = ['1M', '3M', '6M', '1Y', 'All'];
  protected readonly range = signal<HistoryRange>('6M');
  protected readonly points = computed(() =>
    dailyHistory(
      this.snapshots.snapshots(),
      this.portfolios.scopeIds(),
      this.range(),
      localIsoDate(),
      (s) => s.savings,
    ),
  );
}
