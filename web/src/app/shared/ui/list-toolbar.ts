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
    <div class="app-card toolbar">
      <p-iconfield class="toolbar-search">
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
      <div class="toolbar-end">
        <button pButton type="button" severity="secondary" (click)="export.emit()">
          <i class="pi pi-download" aria-hidden="true"></i>
          Export CSV
        </button>
        <button pButton type="button" (click)="add.emit()">
          <i class="pi pi-plus" aria-hidden="true"></i>
          {{ addLabel() }}
        </button>
      </div>
      <ng-content />
    </div>
  `,
  styles: `
    .toolbar {
      padding: 12px;
    }
    .toolbar-search input {
      inline-size: 100%;
    }
    .sort {
      display: flex;
      align-items: center;
      gap: 2px;
    }
    .sort button {
      width: 44px;
      height: 44px;
    }
    @media (max-width: 767.98px) {
      .toolbar-search {
        flex-basis: 100%;
      }
      .toolbar-search input,
      .toolbar-end button {
        min-block-size: 44px;
      }
      .toolbar-end {
        flex: 1 0 100%;
        justify-content: flex-end;
      }
    }
  `,
})
export class ListToolbar {
  protected readonly plFilters = PL_FILTERS;
  protected readonly filterLabelId = `toolbar-filter-${nextId++}`;

  readonly searchLabel = input('Search');
  readonly addLabel = input('Add');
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
