import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatMoney, formatShare } from '../format/money';
import { MoneyPipe } from './money.pipe';

export interface AllocationSlice {
  key: string;
  label: string;
  value: number;
  /** 0 to 100. */
  share: number;
}

/**
 * One whole split into a few parts: a segmented bar (no labels inside: small parts are too narrow
 * for one), and a legend that lists every part with its amount and share (the table view). Colors are the
 * chart series tokens in a fixed order, so a part keeps its color across portfolios.
 */
@Component({
  selector: 'app-allocation-bar',
  imports: [MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar" role="img" [attr.aria-label]="summary()">
      @for (part of parts(); track part.key) {
        <span
          class="block"
          [style.flex-grow]="part.share"
          [style.background]="colorOf(part.key)"
          [title]="part.label + ': ' + percent(part.share)"
        ></span>
      }
    </div>
    <ul class="legend" [class.inline]="inlineLegend()">
      @for (part of parts(); track part.key) {
        <li>
          <span class="swatch" [style.background]="colorOf(part.key)" aria-hidden="true"></span>
          <span class="name">{{ part.label }}</span>
          <span class="amount app-num">{{ part.value | money }}</span>
          <span class="share app-num">{{ percent(part.share) }}</span>
        </li>
      }
    </ul>
  `,
  styles: `
    .bar {
      display: flex;
      gap: 0.125rem;
      height: 1rem;
    }
    .block {
      min-width: 0.25rem;
      border-radius: 0.25rem;
    }
    .legend {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
      gap: 0.5rem;
      align-items: center;
      margin: 0.75rem 0 0;
      padding: 0;
      list-style: none;
      font-size: var(--app-size-support);
    }
    .legend li {
      display: contents;
    }
    /* One wrapping line of parts, for a table below that needs the height. */
    @media (min-width: 768px) {
      .legend.inline {
        display: flex;
        flex-wrap: wrap;
        gap: 0.375rem 1.5rem;
      }
      .legend.inline li {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
    }
    .swatch {
      width: 0.625rem;
      height: 0.625rem;
      border-radius: 3px;
    }
    .name {
      color: var(--app-text-body);
      overflow-wrap: anywhere;
    }
    .amount {
      text-align: end;
    }
    .share {
      color: var(--app-text-muted);
      text-align: end;
    }
  `,
})
export class AllocationBar {
  readonly parts = input.required<readonly AllocationSlice[]>();
  /** Slice keys in color order; a key's position picks its series color. */
  readonly order = input.required<readonly string[]>();
  /** From 768px, run the legend along a line instead of one part per row. */
  readonly inlineLegend = input(false);
  protected readonly percent = formatShare;

  protected readonly summary = computed(() =>
    this.parts()
      .map((p) => `${p.label} ${formatMoney(p.value)} (${this.percent(p.share)})`)
      .join(', '),
  );

  protected colorOf(key: string): string {
    const index = this.order().indexOf(key);
    return `var(--app-series-${(index < 0 ? 0 : index) + 1})`;
  }
}
