import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { SelectButtonModule } from 'primeng/selectbutton';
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

let nextId = 0;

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
    SelectButtonModule,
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
        <button pButton type="button" (click)="add.emit()">
          <i class="pi pi-plus" aria-hidden="true"></i>
          {{ addLabel() }}
        </button>
      </div>
      <details class="list-filters">
        <summary>
          Filters and sort
          @if (plFilter() !== 'all' || extraFilterActive()) {
            <span>· Active</span>
          }
        </summary>
        <div class="filter-options">
          <span [id]="filterLabelId" class="visually-hidden">Show</span>
          <p-selectbutton
            [options]="plFilters"
            optionLabel="label"
            optionValue="value"
            [ngModel]="plFilter()"
            (ngModelChange)="plFilter.set($event)"
            [allowEmpty]="false"
            [ariaLabelledBy]="filterLabelId"
          />
          <span class="sort">
            <p-select
              [options]="sortOptions()"
              optionLabel="label"
              optionValue="value"
              [ngModel]="sort().key"
              (ngModelChange)="setSortKey($event)"
              ariaLabel="Sort by"
            />
            <button
              pButton
              type="button"
              iconOnly
              text
              severity="secondary"
              [attr.aria-label]="sort().order === 1 ? 'Sort descending' : 'Sort ascending'"
              (click)="flipSort()"
            >
              <i
                [class]="sort().order === 1 ? 'pi pi-sort-amount-up-alt' : 'pi pi-sort-amount-down'"
                aria-hidden="true"
              ></i>
            </button>
          </span>
          <ng-content />
          <button class="export" pButton type="button" severity="secondary" (click)="export.emit()">
            <i class="pi pi-download" aria-hidden="true"></i>
            Export CSV
          </button>
        </div>
      </details>
    </div>
  `,
  styles: `
    .list-controls {
      padding: 12px 16px 0;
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
    .list-filters {
      margin-block-start: 4px;
    }
    .list-filters summary {
      inline-size: fit-content;
      min-block-size: 44px;
      align-content: center;
      color: var(--app-text-body);
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
    }
    .list-filters summary span {
      color: var(--app-text-muted);
    }
    .filter-options {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      padding-block-end: 12px;
    }
    .sort {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .sort button {
      inline-size: 44px;
      block-size: 44px;
    }
    @media (max-width: 767.98px) {
      .search-actions input,
      .search-actions button,
      .export {
        min-block-size: 44px;
      }
    }
  `,
})
export class ListToolbar {
  protected readonly plFilters = PL_FILTERS;
  protected readonly filterLabelId = `toolbar-filter-${nextId++}`;

  readonly searchLabel = input('Search');
  readonly addLabel = input('Add');
  readonly extraFilterActive = input(false);
  readonly sortOptions = input.required<SortOption[]>();
  readonly search = model('');
  readonly plFilter = model<PlFilter>('all');
  readonly sort = model.required<Sort>();
  readonly add = output();
  readonly export = output();

  protected setSortKey(key: string): void {
    this.sort.set({ key, order: key === 'name' ? 1 : -1 });
  }

  protected flipSort(): void {
    this.sort.update((s) => ({ ...s, order: s.order === 1 ? -1 : 1 }));
  }
}
