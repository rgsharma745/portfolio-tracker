import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import {
  CategoryScale,
  Chart,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { ThemeService } from '../../core/theme/theme.service';
import { Currency, formatMoney } from '../format/money';
import { amountsHidden } from '../format/privacy';
import { formatDate } from '../format/number';

// Register only what the line chart uses, so the bundle stays small.
Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
);

export interface ChartPoint {
  date: string;
  value: number;
  /** Cost behind the value; null or absent on days without one, which leaves a gap. */
  invested?: number | null;
}

/**
 * One series over time, with a dashed invested line when the points carry one (Chart.js directly; see docs/ARCHITECTURE.md). Colors come from
 * the theme's CSS variables and re-apply when the theme changes. Hover shows a crosshair
 * tooltip with the date and value.
 */
@Component({
  selector: 'app-line-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      <ng-content />
      @if (hasInvested()) {
        <div class="key" aria-hidden="true">
          <span>Value</span>
          <span class="invested">Invested</span>
        </div>
      }
    </div>
    <div class="box" [style.height]="height()">
      <canvas #canvas role="img" [attr.aria-label]="summary()"></canvas>
    </div>
  `,
  styles: `
    canvas {
      font-size: var(--app-size-support);
    }
    /* The page's own text on the left, the key at the right edge of its first row. */
    .head {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 0.25rem 0.75rem;
    }
    .key {
      display: flex;
      grid-area: 1 / 2;
      gap: 0.75rem;
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
    .key span::before {
      content: '';
      display: inline-block;
      width: 1.25rem;
      margin-inline-end: 0.375rem;
      border-block-start: 2px solid var(--app-series-3);
      vertical-align: middle;
    }
    .key .invested::before {
      border-block-start: 2px dashed var(--app-series-1);
    }
    .box {
      position: relative;
      /* Grows only where the page makes the chart a flex column. */
      flex-grow: 1;
      width: 100%;
      margin-block-start: 0.75rem;
    }
  `,
})
export class LineChart {
  readonly points = input.required<readonly ChartPoint[]>();
  /** What the series is, e.g. "Combined value". */
  readonly label = input.required<string>();
  readonly currency = input<Currency>('INR');
  readonly height = input('16.25rem');

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly theme = inject(ThemeService);
  private chart: Chart<'line'> | null = null;

  protected readonly hasInvested = computed(() => this.points().some((p) => p.invested != null));

  /** Accessible name: the series, its first and last values and the latest invested amount. */
  protected readonly summary = computed(() => {
    const pts = this.points();
    if (!pts.length) return `${this.label()}: no data`;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const money = (v: number) => formatMoney(v, this.currency());
    const text = `${this.label()} from ${formatDate(first.date)} (${money(first.value)}) to ${formatDate(last.date)} (${money(last.value)})`;
    return last.invested == null ? text : `${text}, invested ${money(last.invested)}`;
  });

  constructor() {
    afterRenderEffect(() => {
      const points = this.points();
      this.theme.isDark();
      amountsHidden();
      this.render(points);
    });
    inject(DestroyRef).onDestroy(() => this.chart?.destroy());
  }

  private render(points: readonly ChartPoint[]): void {
    const canvas = this.canvas().nativeElement;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return; // e.g. unit tests without canvas support
    const css = getComputedStyle(document.documentElement);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const line = color('--app-series-3');
    const cost = color('--app-series-1');
    const hasInvested = this.hasInvested();
    const fill = ctx.createLinearGradient(0, 0, 0, canvas.clientHeight || 260);
    fill.addColorStop(0, line + '42');
    fill.addColorStop(1, line + '03');
    const muted = color('--app-text-muted');
    const grid = color('--app-hairline');
    const size = Number.parseFloat(getComputedStyle(canvas).fontSize) || 13;
    const numbers = { family: color('--app-font-mono'), size };
    const dates = { family: color('--app-font-sans'), size };
    const currency = this.currency();

    this.chart?.destroy();
    this.chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: points.map((p) => p.date),
        datasets: [
          {
            label: this.label(),
            data: points.map((p) => p.value),
            borderColor: line,
            backgroundColor: fill,
            borderWidth: 2,
            fill: 'origin',
            pointRadius: (item) => (item.dataIndex === points.length - 1 ? 4 : 0),
            pointBackgroundColor: line,
            pointHoverRadius: 4,
            pointHoverBorderWidth: 2,
            pointHoverBorderColor: color('--app-bg'),
            pointHoverBackgroundColor: line,
            tension: 0.25,
          },
          ...(hasInvested
            ? [
                {
                  label: 'Invested',
                  data: points.map((p) => p.invested ?? null),
                  borderColor: cost,
                  borderWidth: 2,
                  borderDash: [6, 4],
                  fill: false,
                  pointRadius: (item: { dataIndex: number }) =>
                    item.dataIndex === points.length - 1 ? 3 : 0,
                  pointBackgroundColor: cost,
                  pointHoverRadius: 4,
                  pointHoverBackgroundColor: cost,
                },
              ]
            : []),
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            titleFont: dates,
            bodyFont: numbers,
            callbacks: {
              title: (items) => formatDate(String(items[0]?.label ?? '')),
              label: (item) => {
                const amount = formatMoney(item.parsed.y, currency);
                if (!hasInvested) return amount;
                return `${item.datasetIndex === 0 ? 'Value' : 'Invested'} ${amount}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { color: grid },
            ticks: {
              color: muted,
              font: dates,
              maxTicksLimit: 6,
              maxRotation: 0,
              callback: (_value, index) => shortDate(points[index]?.date),
            },
          },
          y: {
            grid: { color: grid },
            border: { display: false },
            ticks: {
              // In privacy mode every tick would read ••••; the line's shape is enough.
              display: !amountsHidden(),
              color: muted,
              font: numbers,
              maxTicksLimit: 5,
              precision: 0,
              callback: (value) => formatMoney(Number(value), currency, { compact: true }),
            },
          },
        },
      },
    });
  }
}

function shortDate(iso: string | undefined): string {
  return iso ? formatDate(iso).replace(/ \d{4}$/, '') : '';
}
