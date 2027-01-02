import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TagModule } from '@openng/optimus-ui/tag';
import { Currency } from '../format/money';
import { compactHoldings } from './compact-holdings';
import { HoldingWarning } from './holding-warning';
import { MoneyPipe, PercentPipe } from './money.pipe';
import { PlColorDirective } from './pl-color.directive';

/**
 * A holding in the mobile card list: name, current value, P&L and %, today. The whole card
 * is a button that opens the holding. The compact row keeps the name, value, P&L % and today.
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
        <ng-container [ngTemplateOutlet]="compact() ? summary : content" />
      </button>
    }
    <ng-template #name>
      <span class="title">
        {{ title() }}
        @if (subtitle(); as detail) {
          <span class="subtitle">{{ detail }}&ngsp;</span>
        }
      </span>
    </ng-template>
    <ng-template #summary>
      <span class="card-heading">
        <span class="title">{{ title() }}&ngsp;</span>
        <span class="value app-num">{{ value() | money: currency() }}</span>
      </span>
      <span class="summary-line">
        <span>
          @if (plPercent() !== null) {
            P&L <span class="app-num" [appPl]="pl()">{{ plPercent() | percent2 }}</span>
          }
        </span>
        @if (portfolio(); as portfolioName) {
          <span class="summary-portfolio">{{ portfolioName }}</span>
        }
        <span class="summary-day">
          @if (dayChange() !== undefined) {
            1 Day
            <span class="app-num" [appPl]="dayChange()">{{
              dayChange() | money: currency() : { sign: true }
            }}</span>
          }
        </span>
      </span>
    </ng-template>
    <ng-template #content>
      <span class="card-heading">
        <ng-container [ngTemplateOutlet]="name" />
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
          <span class="value app-num">{{ value() | money: currency() }}</span>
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
      <app-holding-warning [label]="warningLabel()" [message]="message" />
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
    .subtitle {
      display: block;
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
      font-weight: var(--app-weight-regular);
    }
    .card-heading > .value {
      flex: none;
      font-weight: var(--app-weight-semibold);
    }
    .summary-line {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      gap: 0.5rem;
      margin-block-start: 0.25rem;
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
      line-height: 1.5;
    }
    .summary-line .app-num {
      white-space: nowrap;
    }
    .summary-portfolio {
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .summary-day {
      grid-column: 3;
      text-align: end;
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
  /** A small second line: the fund's plan or the company name. */
  readonly subtitle = input<string | null>(null);
  readonly warning = input<string | null>(null);
  readonly warningLabel = input('Quote warning');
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
  protected readonly compact = computed(() => compactHoldings() && !this.readOnly());
}
