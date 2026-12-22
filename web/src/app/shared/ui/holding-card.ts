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
      inset-block-start: 0.25rem;
      inset-inline-start: 0.125rem;
    }
    .has-warning .card-heading {
      padding-inline-start: 1.875rem;
    }
    .holding-row {
      gap: 0;
      padding: 0.875rem 1rem;
    }
    .card-heading {
      display: flex;
      align-items: start;
      justify-content: space-between;
      gap: 0.75rem;
    }
    .heading-end {
      display: flex;
      flex: none;
      gap: 0.5rem;
      max-inline-size: 40%;
      overflow-wrap: anywhere;
    }
    .card-heading i {
      color: var(--app-text-muted);
      font-size: 0.75rem;
      margin-block-start: 0.3125rem;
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
      gap: 0.5rem;
      font-size: var(--app-size-support);
      line-height: 1.5;
    }
    .balances {
      margin-block: 0.625rem;
      padding: 0.5rem 0.625rem;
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
      gap: 0.25rem 0.5rem;
      padding-inline: 0.625rem;
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
      line-height: 1.5;
    }
    .meta-left,
    .meta-right {
      display: grid;
      align-content: start;
      gap: 0.25rem;
    }
    .meta-right {
      text-align: end;
    }
    .performance {
      margin-block-start: 0.625rem;
      padding: 0.5rem 0.625rem 0;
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
