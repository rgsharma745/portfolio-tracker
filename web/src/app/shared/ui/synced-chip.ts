import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatFullTime, formatRecentTime } from '../format/relative-time';

/** Under Invested: when the selected portfolio was last synced, as a quiet chip. */
@Component({
  selector: 'app-synced-chip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <i class="pi pi-sync" aria-hidden="true"></i>
    <!-- Screen readers only: the chip shows just the time. -->
    <span class="visually-hidden">Synced from {{ source() }}</span>
    <time [attr.datetime]="at()" [title]="full()">{{ text() }}</time>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      align-self: start;
      padding: 0.125rem 0.625rem 0.125rem 0.5rem;
      border: 1px solid var(--app-hairline);
      border-radius: 999px;
      background: var(--app-bg-soft);
      color: var(--app-text-body);
      font-size: var(--app-size-support);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .pi {
      font-size: 0.75em;
      color: var(--app-text-muted);
    }
  `,
})
export class SyncedChip {
  /** Where the holdings came from, e.g. "Kite". */
  readonly source = input.required<string>();
  /** ISO time of the last import. */
  readonly at = input.required<string>();
  protected readonly text = computed(() => formatRecentTime(this.at()));
  protected readonly full = computed(() => formatFullTime(this.at()));
}
