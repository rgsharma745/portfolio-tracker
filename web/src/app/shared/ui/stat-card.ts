import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SkeletonModule } from '@openng/optimus-ui/skeleton';
import { Currency } from '../format/money';
import { InlineFigures } from './inline-figures';
import { MoneyPipe, PercentPipe } from './money.pipe';
import { PlColorDirective } from './pl-color.directive';

/** A headline figure with an optional gain/loss delta. */
@Component({
  selector: 'app-stat-card',
  imports: [InlineFigures, MoneyPipe, PercentPipe, PlColorDirective, SkeletonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="app-card stat-card" [attr.aria-busy]="loading()">
      <h3 class="stat-label">{{ label() }}</h3>
      <div class="stat-body">
        @if (loading()) {
          <p-skeleton width="70%" height="1.75rem" />
          <p-skeleton width="45%" height="1rem" styleClass="mt-2" />
        } @else {
          @if (signed()) {
            <p class="stat-value app-num" [appPl]="value()">
              {{ value() | money: currency() : { sign: true, compact: compact() } }}
              @if (percent() !== undefined) {
                <span class="stat-percent">({{ percent() | percent2 }})</span>
              }
            </p>
          } @else {
            <p
              class="stat-value"
              [class.app-num]="!textIsName()"
              [class.app-down]="tone() === 'down' || (danger() && (value() ?? 0) > 0)"
              [class.app-up]="tone() === 'up' || (goodWhenZero() && value() === 0)"
            >
              {{ text() || (value() | money: currency() : { compact: compact() }) }}
            </p>
          }
          @if (note()) {
            <p class="stat-note"><app-inline-figures [text]="note()" /></p>
          }
          <ng-content />
          @if (delta() !== undefined) {
            <p class="stat-delta app-num">
              @if (deltaLabel()) {
                <span class="stat-delta-label">{{ deltaLabel() }}:</span>
              }
              <span class="stat-delta-amount" [appPl]="delta()">
                {{ delta() | money: currency() : { sign: true, compact: compact() } }}
                @if (deltaPercent() !== undefined) {
                  ({{ deltaPercent() | percent2 }})
                }
              </span>
            </p>
          }
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .stat-card {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      min-width: 0;
      padding: 1rem;
      /* Fill the grid cell, so every card in a row is as tall as the tallest one. */
      height: 100%;
    }
    :host-context(.holdings-summary) .stat-card {
      gap: 0.25rem;
      padding: 0.75rem;
      border: 0;
      background: transparent;
    }
    /* Share the label track with neighbouring cells, even when one label wraps. */
    :host-context(.stat-grid),
    :host-context(.stat-grid) .stat-card {
      display: grid;
      grid-row: span 2;
      grid-template-rows: subgrid;
      grid-template-columns: minmax(0, 1fr);
    }
    .stat-body {
      display: flex;
      flex-direction: column;
      gap: inherit;
    }
    .stat-label {
      text-wrap: balance;
      margin: 0;
      font-size: var(--app-size-support);
      font-weight: var(--app-weight-medium);
      color: var(--app-text-body);
    }
    .stat-value {
      margin: 0;
      font-size: var(--app-size-stat);
      font-weight: var(--app-weight-medium);
      line-height: 1.2;
      overflow-wrap: anywhere;
    }
    :host(.primary-stat) .stat-value {
      font-size: var(--app-size-primary);
    }
    .stat-delta {
      margin: 0;
      font-size: var(--app-size-support);
    }
    .stat-percent {
      font-size: var(--app-size-support);
      font-weight: var(--app-weight-regular);
    }
    .stat-note {
      margin: 0;
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
    /* Wraps as a whole under the label on narrow cards. */
    .stat-delta-amount {
      white-space: nowrap;
    }
    .stat-delta-label {
      margin-inline-end: 0.25rem;
      white-space: nowrap;
      color: var(--app-text-muted);
      font-family: var(--app-font-sans);
    }
  `,
})
export class StatCard {
  readonly label = input.required<string>();
  readonly value = input<number | null>(null);
  readonly currency = input<Currency>('INR');
  readonly delta = input<number | null | undefined>(undefined);
  readonly deltaPercent = input<number | null | undefined>(undefined);
  /** Shown before the change, e.g. "1 Day Change" (the colon is added). */
  readonly deltaLabel = input<string>('');
  /** Show the value in red when above zero (e.g. card dues). */
  readonly danger = input(false);
  readonly compact = input(false);
  /** Show the value itself as a gain/loss: signed and colored (P&L, today). */
  readonly signed = input(false);
  /** With `signed`: a percentage after the value. */
  readonly percent = input<number | null | undefined>(undefined);
  /** Show text instead of a money value (e.g. a card name). */
  readonly text = input('');
  /** The text is a name, not a figure: use the UI font instead of the number font. */
  readonly textIsName = input(false);
  /** A small line under the value. Richer content can be projected instead (`<ng-content>`). */
  readonly note = input('');
  /** Color the value (or text) as good or bad, e.g. an urgent due date. */
  readonly tone = input<'up' | 'down' | null>(null);
  /** Show a zero value in green (e.g. nothing pending). */
  readonly goodWhenZero = input(false);
  readonly loading = input(false);
}
