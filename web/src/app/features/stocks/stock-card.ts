import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatUnits } from '../../shared/format/number';
import { HoldingCard } from '../../shared/ui/holding-card';
import { MoneyPipe, PercentPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { companyLine, type StockRow } from './stock-rows';

/** A mobile stock row with the symbol and current value first. */
@Component({
  selector: 'app-stock-card',
  imports: [HoldingCard, MoneyPipe, PercentPipe, PlColorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = row();
    <app-holding-card
      [title]="r.symbol"
      [subtitle]="companyLine(r)"
      [readOnly]="readOnly()"
      [portfolio]="portfolio()"
      [warning]="warning()"
      [warningLabel]="warningLabel()"
      [currency]="r.currency"
      [value]="r.value"
      [invested]="r.invested"
      [pl]="r.pl"
      [plPercent]="r.plPercent"
      [dayChange]="r.dayChange ?? undefined"
      [dayChangePercent]="r.dayChangePercent"
      (open)="open.emit()"
    >
      <span holding-meta
        >Qty. <span class="app-num">{{ units(r.quantity) }}</span></span
      >
      @if (r.avgPrice !== null) {
        <span holding-figure>
          Avg.
          <span class="app-num whitespace-nowrap">{{
            r.avgPrice | money: r.currency : { digits: 2 }
          }}</span>
        </span>
      }
      @if (r.commission !== null) {
        <span holding-figure>
          Buy commission
          <span class="app-num whitespace-nowrap">{{
            r.commission | money: r.currency : { digits: 2 }
          }}</span>
        </span>
      }
      @if (r.xirr !== null) {
        <span holding-figure>
          XIRR
          <span class="app-num whitespace-nowrap" [appPl]="r.xirr">{{
            r.xirr * 100 | percent2
          }}</span>
        </span>
      }
      @if (r.price !== null) {
        <span holding-meta class="latest-price">
          LTP
          <span class="app-num whitespace-nowrap">{{
            r.price | money: r.currency : { digits: 2 }
          }}</span>
        </span>
      }
    </app-holding-card>
  `,
})
export class StockCard {
  readonly row = input.required<StockRow>();
  readonly readOnly = input(false);
  readonly portfolio = input<string | null>(null);
  readonly warning = input<string | null>(null);
  readonly warningLabel = input('Quote warning');
  readonly open = output();

  protected readonly companyLine = companyLine;

  protected units(value: number): string {
    return formatUnits(value);
  }
}
