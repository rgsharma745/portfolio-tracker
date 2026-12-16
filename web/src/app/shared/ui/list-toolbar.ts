import { MobileFilters, mobileFilter } from './mobile-filters';
import { BreakpointService } from '../layout/breakpoint.service';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  viewChild,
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
import { PopoverModule } from '@openng/optimus-ui/popover';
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
    PopoverModule,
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
        <button
          #trigger
          pButton
          type="button"
          severity="secondary"
          iconOnly
          aria-label="Holdings actions"
          title="Holdings actions"
          aria-haspopup="dialog"
          [attr.aria-expanded]="actions.overlayVisible"
          (click)="actions.toggle($event)"
        >
          <i class="pi pi-ellipsis-h" aria-hidden="true"></i>
        </button>
      </div>
      <p-popover
        #actions
        ariaLabel="Holdings actions"
        appendTo="body"
        (onShow)="choices.querySelector('button')?.focus()"
      >
        <div #choices tabindex="-1" class="holdings-actions" (keydown.escape)="focusActions()">
          @if (showAdd()) {
            <button type="button" (click)="actions.hide(); focusActions(); add.emit()">
              <i class="pi pi-plus" aria-hidden="true"></i>{{ addLabel() }}
            </button>
          }
          @if (showImport()) {
            <button type="button" (click)="actions.hide(); focusActions(); importCsv.emit()">
              <i class="pi pi-upload" aria-hidden="true"></i>Import CSV
            </button>
          }
          <button type="button" (click)="actions.hide(); focusActions(); export.emit()">
            <i class="pi pi-download" aria-hidden="true"></i>Export CSV
          </button>
        </div>
      </p-popover>
      @if (!bp.isMobile()) {
        <div class="list-options">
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
          <ng-content />
        </div>
      } @else {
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
    .search-actions > button {
      min-inline-size: 44px;
      min-block-size: 44px;
      flex: none;
      margin-inline-start: auto;
    }
    .holdings-actions {
      display: grid;
      min-inline-size: 10rem;
    }
    .holdings-actions button {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 0 12px;
      min-block-size: 44px;
      border-radius: var(--app-radius-control);
      color: var(--app-text);
      background: transparent;
      cursor: pointer;
      font-weight: 500;
    }
    .holdings-actions button:hover,
    .holdings-actions button:focus-visible {
      background: var(--app-bg-soft);
    }
    .holdings-actions button:focus-visible {
      outline: 2px solid var(--p-primary-color);
    }
    .holdings-actions i {
      color: var(--app-text-body);
    }
    .list-options {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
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
      .search-actions input {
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
  readonly importCsv = output();
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  focusActions(): void {
    this.trigger().nativeElement.focus({ preventScroll: true });
  }

  protected readonly sortChoices = computed(() => sortChoices(this.sortOptions()));
  protected readonly selectedSort = computed(() => `${this.sort().key}:${this.sort().order}`);

  protected setSort(id: string): void {
    const choice = this.sortChoices().find((option) => option.id === id);
    if (choice) this.sort.set(choice.sort);
  }
}
