import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatUnits } from '../../shared/format/number';
import { HoldingCard } from '../../shared/ui/holding-card';
import { MoneyPipe, PercentPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import type { StockRow } from './stock-rows';

/** A mobile stock row with the symbol and current value first. */
@Component({
  selector: 'app-stock-card',
  imports: [HoldingCard, MoneyPipe, PercentPipe, PlColorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = row();
    <app-holding-card
      [title]="r.symbol"
      [currency]="r.currency"
      [value]="r.value"
      [invested]="r.invested"
      [pl]="r.pl"
      [plPercent]="r.plPercent"
      [dayChange]="r.dayChange ?? undefined"
      (open)="open.emit()"
    >
      <span holding-meta>
        Qty. <span class="app-num">{{ units(r.quantity) }}</span>
        @if (r.avgPrice !== null) {
          · Avg. <span class="app-num">{{ r.avgPrice | money: r.currency : { digits: 2 } }}</span>
        }
      </span>
      @if (r.price !== null) {
        <span holding-meta>
          LTP <span class="app-num">{{ r.price | money: r.currency : { digits: 2 } }}</span>
          @if (r.dayChangePercent !== null) {
            <span class="app-num whitespace-nowrap" [appPl]="r.dayChange">
              ({{ r.dayChangePercent | percent2 }})
            </span>
          }
        </span>
      }
      <ng-content />
    </app-holding-card>
  `,
})
export class StockCard {
  readonly row = input.required<StockRow>();
  readonly open = output();

  protected units(value: number): string {
    return formatUnits(value);
  }
}
