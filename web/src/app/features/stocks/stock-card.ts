import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatUnits } from '../../shared/format/number';
import { MoneyPipe, PercentPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import type { StockRow } from './stock-rows';

/** A mobile stock row with the symbol and current value first. */
@Component({
  selector: 'app-stock-card',
  imports: [MoneyPipe, PercentPipe, PlColorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = row();
    <button type="button" class="holding-row" (click)="open.emit()">
      <span class="line">
        <span class="symbol">
          <span class="symbol-name">{{ r.symbol }}</span>
          <ng-content />
        </span>
        <span class="end value app-num" [appPl]="r.pl">{{ r.value | money: r.currency }}</span>
      </span>
      <span class="line">
        <span class="muted">
          Qty. <span class="app-num">{{ units(r.quantity) }}</span>
          @if (r.avgPrice !== null) {
            · Avg. <span class="app-num">{{ r.avgPrice | money: r.currency : { digits: 2 } }}</span>
          }
        </span>
        <span class="end app-num" [appPl]="r.pl">{{ r.plPercent | percent2 }}</span>
      </span>
      <span class="line">
        <span class="muted"
          >Invested <span class="app-num">{{ r.invested | money: r.currency }}</span></span
        >
        <span class="end muted">
          LTP <span class="app-num">{{ r.price | money: r.currency : { digits: 2 } }}</span>
          @if (r.dayChangePercent !== null) {
            <span class="day-percent app-num" [appPl]="r.dayChange"
              >({{ r.dayChangePercent | percent2 }})</span
            >
          }
        </span>
      </span>
      <i class="pi pi-chevron-right" aria-hidden="true"></i>
    </button>
  `,
  styles: `
    .line {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
    }
    .muted {
      min-width: 0;
      color: var(--app-text-muted);
      font-size: 13px;
    }
    .end {
      min-inline-size: 0;
      overflow-wrap: anywhere;
      text-align: end;
      font-size: 13px;
    }
    .symbol {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      min-width: 0;
    }
    .symbol-name {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .value {
      font-size: 16px;
      font-weight: 600;
    }
    .day-percent {
      margin-inline-start: 4px;
    }
  `,
})
export class StockCard {
  readonly row = input.required<StockRow>();
  readonly open = output();

  protected units(value: number): string {
    return formatUnits(value);
  }
}
