import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Currency } from '../format/money';
import { MoneyPipe, PercentPipe } from './money.pipe';
import { PlColorDirective } from './pl-color.directive';

/**
 * A holding in the mobile card list: name, current value, P&L and %, today. The whole card
 * is a button that opens the holding. Tags (portfolio, stale) go in the projected content.
 */
@Component({
  selector: 'app-holding-card',
  imports: [MoneyPipe, PercentPipe, PlColorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="holding-row" (click)="open.emit()">
      <span class="title">{{ title() }}</span>
      <span class="value app-num" [appPl]="pl()">{{ value() | money: currency() }}</span>
      <span class="invested">
        Invested <span class="app-num whitespace-nowrap">{{ invested() | money: currency() }}</span>
      </span>
      <span class="figures"><ng-content select="[holding-figure]" /></span>
      <span class="meta">
        <ng-content select="[holding-meta]" />
        <ng-content />
      </span>
      @if (pl() !== null || dayChange() !== undefined) {
        <span class="performance">
          @if (pl() !== null) {
            <span class="return">
              <span class="metric-label">P&L&ngsp;</span>
              <span class="app-num whitespace-nowrap" [appPl]="pl()">
                {{ pl() | money: currency() : { sign: true } }}
                @if (plPercent() !== null) {
                  ({{ plPercent() | percent2 }})
                }
              </span>
            </span>
          }
          @if (dayChange() !== undefined) {
            <span class="day-change">
              <span class="metric-label">1 Day Change&ngsp;</span>
              <span class="app-num whitespace-nowrap" [appPl]="dayChange()">
                {{ dayChange() | money: currency() : { sign: true } }}
                @if (dayChangePercent() !== null) {
                  ({{ dayChangePercent() | percent2 }})
                }
              </span>
            </span>
          }
        </span>
      }
      <i class="pi pi-chevron-right" aria-hidden="true"></i>
    </button>
  `,
  styles: `
    .holding-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      gap: 4px 12px;
    }
    .title {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .value,
    .figures {
      text-align: end;
    }
    .value {
      white-space: nowrap;
      font-weight: 600;
    }
    .invested,
    .performance,
    .meta,
    .figures {
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .invested,
    .meta,
    .metric-label {
      color: var(--app-text-muted);
    }
    .meta {
      grid-column: 1 / -1;
      display: grid;
      gap: 2px;
      justify-items: start;
    }
    .performance {
      grid-column: 1 / -1;
      margin-block-start: 4px;
      padding-block-start: 6px;
      border-block-start: 1px solid var(--app-hairline);
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px 12px;
    }
    .day-change {
      margin-inline-start: auto;
      text-align: end;
    }
    .metric-label {
      display: block;
    }
  `,
})
export class HoldingCard {
  readonly title = input.required<string>();
  readonly value = input<number | null>(null);
  readonly currency = input<Currency>('INR');
  readonly pl = input<number | null>(null);
  readonly plPercent = input<number | null>(null);
  /** Leave undefined to hide the "today" line. */
  readonly dayChange = input<number | null | undefined>(undefined);
  readonly dayChangePercent = input<number | null>(null);
  readonly invested = input.required<number | null>();
  readonly open = output();
}
