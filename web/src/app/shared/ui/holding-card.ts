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
        <span class="value app-num">{{ value() | money: currency() }}</span>
      </span>
      <span class="bottom">
        <span class="meta">
          <ng-content />
          @if (meta()) {
            <span>{{ meta() }}</span>
          }
        </span>
        <span class="figures">
          <span>
            P&L
            <span class="app-num" [appPl]="pl()"
              >{{ pl() | money: currency() : { sign: true } }} ({{ plPercent() | percent2 }})</span
            >
          </span>
          @if (dayChange() !== undefined) {
            <span>
              1 Day Change:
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
      display: flex;
      justify-content: space-between;
      gap: 12px;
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
    .value {
      min-inline-size: 0;
      text-align: end;
      overflow-wrap: anywhere;
      font-weight: 600;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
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
  readonly meta = input('');
  readonly open = output();
}
