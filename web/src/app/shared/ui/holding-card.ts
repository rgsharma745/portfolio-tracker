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
      <span class="top">
        <span class="title">{{ title() }}</span>
        <span class="valuation">
          <span class="value app-num" [appPl]="pl()">{{ value() | money: currency() }}</span>
          @if (pl() !== null) {
            <span class="app-num return" [appPl]="pl()">
              {{ pl() | money: currency() : { sign: true } }}
              @if (plPercent() !== null) {
                ({{ plPercent() | percent2 }})
              }
            </span>
          }
        </span>
      </span>
      <span class="bottom">
        <span class="meta">
          <span
            >Invested <span class="app-num">{{ invested() | money: currency() }}</span></span
          >
          <ng-content select="[holding-meta]" />
          <ng-content />
        </span>
        <span class="figures">
          @if (dayChange() !== undefined) {
            <span>
              1 Day Change
              <span class="app-num whitespace-nowrap" [appPl]="dayChange()">{{
                dayChange() | money: currency() : { sign: true }
              }}</span>
            </span>
          }
          <ng-content select="[holding-figure]" />
        </span>
      </span>
      <i class="pi pi-chevron-right" aria-hidden="true"></i>
    </button>
  `,
  styles: `
    .top {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      gap: 8px 12px;
    }
    .bottom {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
      gap: 8px;
    }
    .title {
      min-inline-size: 0;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .valuation {
      display: grid;
      justify-items: end;
      text-align: end;
      white-space: nowrap;
    }
    .value {
      font-weight: 600;
    }
    .return {
      font-size: 12px;
    }
    .meta {
      display: grid;
      justify-items: start;
      align-content: start;
      gap: 4px;
      min-inline-size: 0;
      overflow-wrap: anywhere;
      color: var(--app-text-muted);
      font-size: 13px;
    }
    .figures {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      min-inline-size: 0;
      text-align: end;
      font-size: 13px;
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
  readonly invested = input.required<number | null>();
  readonly open = output();
}
