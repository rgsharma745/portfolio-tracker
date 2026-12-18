import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TagModule } from '@openng/optimus-ui/tag';
import { Currency } from '../format/money';
import { HoldingWarning } from './holding-warning';
import { MoneyPipe, PercentPipe } from './money.pipe';
import { PlColorDirective } from './pl-color.directive';

/**
 * A holding in the mobile card list: name, current value, P&L and %, today. The whole card
 * is a button that opens the holding.
 */
@Component({
  selector: 'app-holding-card',
  imports: [NgTemplateOutlet, MoneyPipe, PercentPipe, PlColorDirective, TagModule, HoldingWarning],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (readOnly()) {
      <div class="holding-row" [class.has-warning]="warning()">
        <ng-container [ngTemplateOutlet]="content" />
      </div>
    } @else {
      <button
        type="button"
        class="holding-row"
        [class.has-warning]="warning()"
        (click)="open.emit()"
      >
        <ng-container [ngTemplateOutlet]="content" />
      </button>
    }
    <ng-template #content>
      <span class="card-heading">
        <span class="title">{{ title() }}</span>
        <span class="heading-end">
          @if (portfolio(); as name) {
            <p-tag [value]="name" severity="secondary" />
          }
          @if (!readOnly()) {
            <i class="pi pi-chevron-right" aria-hidden="true"></i>
          }
        </span>
      </span>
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
        <span class="meta-left"><ng-content select="[holding-meta]" /></span>
        <span class="meta-right"><ng-content select="[holding-figure]" /></span>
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
    </ng-template>
    @if (warning(); as message) {
      <app-holding-warning [message]="message" />
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }
    app-holding-warning {
      position: absolute;
      inset-block-start: 4px;
      inset-inline-start: 2px;
    }
    .has-warning .card-heading {
      padding-inline-start: 30px;
    }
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
    .heading-end {
      display: flex;
      flex: none;
      gap: 8px;
      max-inline-size: 40%;
      overflow-wrap: anywhere;
    }
    .card-heading i {
      color: var(--app-text-muted);
      font-size: 12px;
      margin-block-start: 5px;
    }
    .title {
      min-inline-size: 0;
      font-weight: var(--app-weight-semibold);
      overflow-wrap: anywhere;
    }
    .balances,
    .performance {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: 8px;
      font-size: var(--app-size-support);
      line-height: 1.5;
    }
    .balances {
      margin-block: 10px;
      padding: 8px 10px;
      border-radius: var(--app-radius-control);
      background: var(--app-bg-soft);
    }
    .balances .app-num {
      font-size: var(--app-size-body);
      font-weight: var(--app-weight-semibold);
      white-space: nowrap;
    }
    .meta {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 8px;
      padding-inline: 10px;
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
      line-height: 1.5;
    }
    .meta-left,
    .meta-right {
      display: grid;
      align-content: start;
      gap: 4px;
    }
    .meta-right {
      text-align: end;
    }
    .performance {
      margin-block-start: 10px;
      padding: 8px 10px 0;
      border-block-start: 1px solid var(--app-hairline);
    }
    .invested,
    .day-change {
      text-align: end;
    }
    .day-change {
      grid-column: 2;
    }
    .metric-label {
      display: block;
      color: var(--app-text-muted);
    }
  `,
})
export class HoldingCard {
  readonly title = input.required<string>();
  readonly warning = input<string | null>(null);
  readonly portfolio = input<string | null>(null);
  readonly value = input<number | null>(null);
  readonly currency = input<Currency>('INR');
  readonly pl = input<number | null>(null);
  readonly plPercent = input<number | null>(null);
  /** Leave undefined to hide the "today" line. */
  readonly dayChange = input<number | null | undefined>(undefined);
  readonly dayChangePercent = input<number | null>(null);
  readonly invested = input.required<number | null>();
  readonly readOnly = input(false);
  readonly open = output();
}
