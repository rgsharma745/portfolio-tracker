import { ActionMenu } from './action-menu';
import { compactHoldings, setCompactHoldings } from './compact-holdings';
import { ListFilters, listFilter } from './list-filters';
import { BreakpointService } from '../layout/breakpoint.service';
import {
  ChangeDetectionStrategy,
  Component,
  viewChild,
  computed,
  inject,
  input,
  model,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { PlFilter, Sort, SortOption } from '../format/sort';

const PL_FILTERS: { label: string; value: PlFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Gainers', value: 'gainers' },
  { label: 'Losers', value: 'losers' },
];

/**
 * Above a holdings list: search, Gainers/Losers filter, a sort menu (it mirrors the table
 * header sorting and also offers sorts without a column, such as P&L %), Export CSV and Add.
 * On phones the menu also switches between detailed cards and compact rows.
 */
@Component({
  selector: 'app-list-toolbar',
  imports: [
    ListFilters,
    FormsModule,
    ActionMenu,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="list-tools">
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
      <div class="list-commands">
        <app-list-filters
          [sortOptions]="listSortOptions()"
          [(sort)]="sort"
          defaultKey="value"
          [filters]="listFilters()"
        />
        <app-action-menu label="Holdings actions">
          @if (showAdd()) {
            <button type="button" (click)="add.emit()">
              <i class="pi pi-plus" aria-hidden="true"></i>{{ addLabel() }}
            </button>
          }
          @if (showImport()) {
            <button type="button" (click)="importCsv.emit()">
              <i class="pi pi-upload" aria-hidden="true"></i>Import CSV
            </button>
          }
          @if (syncLabel()) {
            <button type="button" (click)="sync.emit()">
              <i class="pi pi-sync" aria-hidden="true"></i>{{ syncLabel() }}
            </button>
          }
          <button type="button" (click)="export.emit()">
            <i class="pi pi-download" aria-hidden="true"></i>Export CSV
          </button>
          @if (bp.isMobile()) {
            <button type="button" (click)="toggleCompact()">
              <i class="pi" [class]="compact() ? 'pi-th-large' : 'pi-bars'" aria-hidden="true"></i
              >{{ compact() ? 'Show detailed cards' : 'Show compact rows' }}
            </button>
          }
        </app-action-menu>
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      padding: 0.75rem 1rem;
      @media (width < 768px) {
        border-block-end: 1px solid var(--app-hairline);
      }
    }
    input {
      inline-size: 100%;
      min-block-size: 2.75rem;
    }
  `,
})
export class ListToolbar {
  protected readonly bp = inject(BreakpointService);
  protected readonly compact = compactHoldings;
  readonly includeClosed = model<boolean>();
  protected readonly listFilters = computed(() => [
    ...(this.includeClosed() === undefined
      ? []
      : [
          listFilter(
            'Positions',
            [
              { label: 'Open positions', value: 'open' },
              { label: 'Include closed positions', value: 'all' },
            ],
            this.includeClosed() ? 'all' : 'open',
            (v) => this.includeClosed.set(v === 'all'),
          ),
        ]),
    listFilter('Returns', PL_FILTERS, this.plFilter(), (v) => this.plFilter.set(v)),
  ]);
  protected readonly listSortOptions = computed(() => [
    ...this.sortOptions(),
    { label: '1 Day Change (%)', value: 'dayChangePercent' },
  ]);

  readonly searchLabel = input('Search');
  readonly addLabel = input('Add');
  readonly showImport = input(false);
  /** Names the sync action, e.g. "Sync from Kite"; empty hides it. */
  readonly syncLabel = input('');
  readonly showAdd = input(true);
  readonly sortOptions = input.required<SortOption[]>();
  readonly search = model('');
  readonly plFilter = model<PlFilter>('all');
  readonly sort = model.required<Sort>();
  readonly add = output();
  readonly export = output();
  readonly importCsv = output();
  readonly sync = output();
  private readonly menu = viewChild.required(ActionMenu);

  protected toggleCompact(): void {
    setCompactHoldings(!compactHoldings());
  }

  focusActions(): void {
    this.menu().focusActions();
  }
}
