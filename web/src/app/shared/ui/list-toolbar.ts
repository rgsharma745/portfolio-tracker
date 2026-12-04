import { NgTemplateOutlet } from '@angular/common';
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
    NgTemplateOutlet,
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
    <div class="app-card toolbar" [class.compact-filters]="compactFilters()">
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
      @if (compactFilters()) {
        <button class="toolbar-add" pButton type="button" (click)="add.emit()">
          <i class="pi pi-plus" aria-hidden="true"></i>
          {{ addLabel() }}
        </button>
      } @else {
        <ng-container *ngTemplateOutlet="returnsFilter" />
      }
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
        @if (!compactFilters()) {
          <button pButton type="button" (click)="add.emit()">
            <i class="pi pi-plus" aria-hidden="true"></i>
            {{ addLabel() }}
          </button>
        }
      </div>
      @if (compactFilters()) {
        <details class="toolbar-filters">
          <summary>
            Filters
            @if (plFilter() !== 'all' || extraFilterActive()) {
              <span>· Active</span>
            }
          </summary>
          <div class="filter-options">
            <ng-container *ngTemplateOutlet="returnsFilter" />
            <ng-container *ngTemplateOutlet="extraFilters" />
          </div>
        </details>
      } @else {
        <ng-container *ngTemplateOutlet="extraFilters" />
      }
    </div>
    <ng-template #returnsFilter>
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
    </ng-template>
    <ng-template #extraFilters><ng-content /></ng-template>
  `,
  styles: `
    .toolbar {
      padding: 12px;
    }
    .toolbar-filters {
      flex-basis: 100%;
      border-block-start: 1px solid var(--app-hairline);
    }
    .toolbar-filters summary {
      align-content: center;
      min-block-size: 44px;
      cursor: pointer;
      font-weight: 600;
    }
    .toolbar-filters summary span {
      color: var(--app-text-muted);
    }
    .filter-options {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 16px;
      padding-block-end: 4px;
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
      .compact-filters .toolbar-search {
        flex: 1 1 10rem;
      }
      .compact-filters .toolbar-end {
        flex: 1 1 auto;
      }
      .toolbar-add,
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
  readonly compactFilters = input(false);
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
