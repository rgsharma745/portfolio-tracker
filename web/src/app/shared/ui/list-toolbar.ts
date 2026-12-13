import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { PlFilter, Sort } from '../format/sort';

export interface SortOption {
  label: string;
  value: string;
}

const PL_FILTERS: { label: string; value: PlFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Gainers', value: 'gainers' },
  { label: 'Losers', value: 'losers' },
];

/**
 * Above a holdings list: search, Gainers/Losers filter, a sort menu (it mirrors the table
 * header sorting and also offers sorts without a column, such as P&L %), Export CSV and Add.
 */
@Component({
  selector: 'app-list-toolbar',
  imports: [
    FormsModule,
    ButtonModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    SelectModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="list-controls">
      <div class="search-actions">
        <p-iconfield>
          <p-inputicon class="pi pi-search" />
          <input
            pInputText
            type="search"
            [placeholder]="searchLabel()"
            [attr.aria-label]="searchLabel()"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
          />
        </p-iconfield>
        @if (showAdd()) {
          <button pButton type="button" (click)="add.emit()">
            <i class="pi pi-plus" aria-hidden="true"></i>
            {{ addLabel() }}
          </button>
        }
      </div>
      <div class="list-options">
        <div class="return-filters" role="group" aria-label="Show">
          @for (option of plFilters; track option.value) {
            <button
              type="button"
              [attr.aria-pressed]="plFilter() === option.value"
              (click)="plFilter.set(option.value)"
            >
              {{ option.label }}
            </button>
          }
        </div>
        <div class="sort-picker">
          <label for="holdings-sort">Sort by</label>
          <p-select
            inputId="holdings-sort"
            ariaLabel="Sort by"
            [options]="sortChoices()"
            optionLabel="label"
            optionValue="id"
            [ngModel]="selectedSort()"
            (ngModelChange)="setSort($event)"
            appendTo="body"
            [fluid]="true"
          />
        </div>
        <div class="list-actions">
          <ng-content />
          <button pButton type="button" severity="secondary" (click)="export.emit()">
            <i class="pi pi-download" aria-hidden="true"></i>
            Export CSV
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }
    .list-controls {
      padding: 12px 16px;
      border-block-end: 1px solid var(--app-hairline);
    }
    .search-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .search-actions p-iconfield {
      flex: 1 1 20rem;
      max-inline-size: 28rem;
      min-inline-size: 0;
    }
    .search-actions input {
      inline-size: 100%;
    }
    .search-actions button {
      flex: none;
      margin-inline-start: auto;
    }
    .list-options,
    .list-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
    }
    .list-options {
      margin-block-start: 12px;
    }
    .list-options label {
      white-space: nowrap;
      color: var(--app-text-body);
      font-size: 0.8125rem;
      font-weight: 500;
    }
    .return-filters {
      display: flex;
      gap: 4px;
      padding: 3px;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-control);
      background: var(--app-bg-soft);
    }
    .return-filters button {
      flex: 1;
      min-block-size: 32px;
      padding: 0 12px;
      border: 1px solid transparent;
      border-radius: var(--app-radius-control);
      background: transparent;
      color: var(--app-text-body);
      font: 500 0.875rem var(--app-font-sans);
      cursor: pointer;
    }
    .return-filters button[aria-pressed='true'] {
      border-color: var(--app-hairline);
      background: var(--app-bg);
      color: var(--app-text);
      font-weight: 600;
    }
    .sort-picker {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1 1 15rem;
      max-inline-size: 20rem;
    }
    .sort-picker p-select {
      flex: 1;
      min-inline-size: 0;
    }
    .list-actions {
      justify-content: space-between;
      align-items: center;
      margin-inline-start: auto;
    }
    @container (width < 39rem) {
      .list-options {
        gap: 8px;
      }
      .return-filters {
        flex-basis: 100%;
      }
      .sort-picker {
        flex-basis: 100%;
        max-inline-size: none;
      }
      .list-actions {
        flex-basis: 100%;
      }
      .list-actions button {
        margin-inline-start: auto;
      }
      .return-filters button,
      .search-actions input,
      .search-actions button,
      .list-actions button {
        min-block-size: 44px;
      }
    }
  `,
})
export class ListToolbar {
  protected readonly plFilters = PL_FILTERS;

  readonly searchLabel = input('Search');
  readonly addLabel = input('Add');
  readonly showAdd = input(true);
  readonly sortOptions = input.required<SortOption[]>();
  readonly search = model('');
  readonly plFilter = model<PlFilter>('all');
  readonly sort = model.required<Sort>();
  readonly add = output();
  readonly export = output();

  protected readonly sortChoices = computed(() =>
    this.sortOptions().flatMap(({ label, value }) => {
      const named = value === 'name';
      return [
        {
          id: `${value}:-1`,
          label: `${label} · ${named ? 'Z to A' : 'high to low'}`,
          sort: { key: value, order: -1 } as const,
        },
        {
          id: `${value}:1`,
          label: `${label} · ${named ? 'A to Z' : 'low to high'}`,
          sort: { key: value, order: 1 } as const,
        },
      ];
    }),
  );
  protected readonly selectedSort = computed(() => `${this.sort().key}:${this.sort().order}`);

  protected setSort(id: string): void {
    const choice = this.sortChoices().find((option) => option.id === id);
    if (choice) this.sort.set(choice.sort);
  }
}
