import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { InlineFigures } from './inline-figures';

export interface EntryDetail {
  label: string;
  value: string;
  /** Short heading shared by related figures in a long list. */
  group?: string;
  /** Desktop tables already show this figure as a column. */
  column?: boolean;
}

/**
 * The figures behind one record (RSU/ESOP, ESPP, a fund category): columns under a desktop row, label and value
 * pairs on a phone card. With `summaryFor` the list folds behind a Details control.
 */
@Component({
  selector: 'app-entry-details',
  imports: [InlineFigures, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (summaryFor(); as name) {
      <details>
        <summary [attr.aria-label]="'Details for ' + name">Details</summary>
        <ng-container [ngTemplateOutlet]="list" />
      </details>
    } @else {
      <ng-container [ngTemplateOutlet]="list" />
    }
    <ng-template #list>
      @for (group of groups(); track group.title) {
        @if (group.title) {
          <h3>{{ group.title }}</h3>
        }
        <dl>
          @for (detail of group.items; track $index) {
            <div>
              <dt>{{ detail.label }}</dt>
              <dd><app-inline-figures [text]="detail.value" /></dd>
            </div>
          }
        </dl>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      font-size: var(--app-size-support);
      white-space: normal;
    }
    summary {
      min-height: 2.75rem;
      align-content: center;
      font-size: var(--app-size-body);
      cursor: pointer;
    }
    summary:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
      border-radius: 0.25rem;
    }
    h3 {
      margin: 1rem 0 0.5rem;
      font-size: var(--app-size-label);
      font-weight: var(--app-weight-semibold);
    }
    h3:first-child {
      margin-block-start: 0;
    }
    summary + h3 {
      margin-block-start: 0.25rem;
    }
    dl {
      display: grid;
      gap: 0.375rem;
      margin: 0;
    }
    dl > div {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0 0.75rem;
      min-width: 0;
    }
    dt {
      color: var(--app-text-body);
    }
    dd {
      margin: 0;
      overflow-wrap: anywhere;
    }
    @media (min-width: 768px) {
      dl {
        grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
        gap: 0.75rem 1.5rem;
      }
      dl > div {
        display: block;
      }
      dd {
        margin-block-start: 0.125rem;
        font-size: var(--app-size-label);
      }
    }
  `,
})
export class EntryDetails {
  readonly details = input.required<readonly EntryDetail[]>();
  /** Names the record and folds the list behind a Details control. */
  readonly summaryFor = input('');
  protected readonly groups = computed(() => {
    const groups = new Map<string, EntryDetail[]>();
    for (const detail of this.details()) {
      const title = detail.group ?? '';
      groups.set(title, [...(groups.get(title) ?? []), detail]);
    }
    return [...groups].map(([title, items]) => ({ title, items }));
  });
}
