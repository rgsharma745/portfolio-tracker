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
      <span class="card-heading">
        <span class="title">{{ title() }}</span>
        <i class="pi pi-chevron-right" aria-hidden="true"></i>
      </span>
      <span class="tags"><ng-content /></span>
      <span class="balances">
        <span>
          <span class="metric-label">Current value&ngsp;</span>
          <span class="value app-num" [appPl]="pl()">{{ value() | money: currency() }}</span>
        </span>
        <span class="invested">
          <span class="metric-label">Invested&ngsp;</span>
          <span class="app-num whitespace-nowrap">{{ invested() | money: currency() }}</span>
        </span>
      </span>
      <span class="meta">
        <ng-content select="[holding-meta]" />
        <ng-content select="[holding-figure]" />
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
    </button>
  `,
  styles: `
    .holding-row {
      gap: 0;
      padding: 14px 16px;
    }
    .card-heading {
      display: flex;
      align-items: start;
      justify-content: space-between;
      gap: 12px;
    }
    .card-heading i {
      color: var(--app-text-muted);
      font-size: 12px;
      margin-block-start: 5px;
    }
    .title {
      font-weight: 650;
      overflow-wrap: anywhere;
    }
    .tags:empty {
      display: none;
    }
    .balances,
    .performance {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: 8px;
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .balances {
      margin-block: 10px;
      padding: 8px 10px;
      border-radius: var(--app-radius-control);
      background: var(--app-bg-soft);
    }
    .balances .app-num {
      font-size: 0.9375rem;
      font-weight: 600;
      white-space: nowrap;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 8px;
      padding-inline: 10px;
      color: var(--app-text-muted);
      font-size: 0.8125rem;
      line-height: 1.5;
    }
    .performance {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      margin-block-start: 10px;
      padding: 8px 10px 0;
      border-block-start: 1px solid var(--app-hairline);
    }
    .invested,
    .day-change {
      text-align: end;
    }
    .day-change {
      margin-inline-start: auto;
    }
    .metric-label {
      display: block;
      color: var(--app-text-muted);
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
