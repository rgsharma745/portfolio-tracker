import { MobileFilters, mobileFilter } from './mobile-filters';
import { BreakpointService } from '../layout/breakpoint.service';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { PlFilter, Sort, SortOption, sortChoices } from '../format/sort';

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
    MobileFilters,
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
            [placeholder]="bp.isMobile() ? 'Search' : searchLabel()"
            [attr.aria-label]="searchLabel()"
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
          />
        </p-iconfield>
        @if (bp.isMobile() && !showImport()) {
          <button
            pButton
            type="button"
            severity="secondary"
            aria-label="Export CSV"
            iconOnly
            (click)="export.emit()"
          >
            <i class="pi pi-download" aria-hidden="true"></i>
          </button>
        }
        @if (showAdd()) {
          <button pButton type="button" (click)="add.emit()">
            <i class="pi pi-plus" aria-hidden="true"></i>
            {{ addLabel() }}
          </button>
        }
      </div>
      <div class="list-options" [class.hidden]="bp.isMobile() && !showImport()">
        @if (!bp.isMobile()) {
          <span id="holdings-filter-label" class="visually-hidden">Show</span>
          <p-selectbutton
            class="return-filters"
            ariaLabelledBy="holdings-filter-label"
            [options]="plFilters"
            optionLabel="label"
            optionValue="value"
            [ngModel]="plFilter()"
            (ngModelChange)="plFilter.set($event)"
            [allowEmpty]="false"
            [fluid]="true"
            size="small"
          />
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
        }
        <div class="list-actions">
          <ng-content />
          <button pButton type="button" severity="secondary" (click)="export.emit()">
            <i class="pi pi-download" aria-hidden="true"></i>
            Export CSV
          </button>
        </div>
      </div>
      @if (bp.isMobile()) {
        <app-mobile-filters
          [count]="count()"
          [noun]="noun()"
          [sortOptions]="mobileSortOptions()"
          [(sort)]="sort"
          defaultKey="value"
          [filters]="mobileFilters()"
        />
      }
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
    .list-options.hidden {
      display: none;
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
      .search-actions input,
      .search-actions button,
      .list-actions button {
        min-block-size: 44px;
      }
    }
  `,
})
export class ListToolbar {
  protected readonly bp = inject(BreakpointService);
  readonly count = input.required<number>();
  readonly noun = input.required<string>();
  readonly includeClosed = model<boolean>();
  protected readonly mobileFilters = computed(() => [
    ...(this.includeClosed() === undefined
      ? []
      : [
          mobileFilter(
            'Positions',
            [
              { label: 'Open positions', value: 'open' },
              { label: 'Include closed positions', value: 'all' },
            ],
            this.includeClosed() ? 'all' : 'open',
            (v) => this.includeClosed.set(v === 'all'),
          ),
        ]),
    mobileFilter('Returns', PL_FILTERS, this.plFilter(), (v) => this.plFilter.set(v)),
  ]);
  protected readonly mobileSortOptions = computed(() => [
    ...this.sortOptions(),
    { label: '1 Day Change (%)', value: 'dayChangePercent' },
  ]);
  protected readonly plFilters = PL_FILTERS;

  readonly searchLabel = input('Search');
  readonly addLabel = input('Add');
  readonly showImport = input(false);
  readonly showAdd = input(true);
  readonly sortOptions = input.required<SortOption[]>();
  readonly search = model('');
  readonly plFilter = model<PlFilter>('all');
  readonly sort = model.required<Sort>();
  readonly add = output();
  readonly export = output();

  protected readonly sortChoices = computed(() => sortChoices(this.sortOptions()));
  protected readonly selectedSort = computed(() => `${this.sort().key}:${this.sort().order}`);

  protected setSort(id: string): void {
    const choice = this.sortChoices().find((option) => option.id === id);
    if (choice) this.sort.set(choice.sort);
  }
}
