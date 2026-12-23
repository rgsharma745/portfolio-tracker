import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  TemplateRef,
  computed,
  contentChild,
  contentChildren,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TableModule, type TablePassThrough } from '@openng/optimus-ui/table';
import { Currency } from '../format/money';
import { formatDate, formatUnits } from '../format/number';
import { Sort } from '../format/sort';
import { BreakpointService } from '../layout/breakpoint.service';
import { MoneyPipe, PercentPipe } from './money.pipe';
import { PlColorDirective } from './pl-color.directive';

export type ColumnType = 'text' | 'money' | 'pl' | 'percent' | 'units' | 'date' | 'custom';

export interface Column<T> {
  /** Row field shown in the cell and used for sorting. */
  key: string;
  header: string;
  type?: ColumnType;
  /** Defaults to true, except for `custom` columns. */
  sortable?: boolean;
  currency?: Currency | ((row: T) => Currency);
  /** Visually hidden header (e.g. an actions column). */
  hiddenHeader?: boolean;
  /** Right-align a custom column (numeric types are right-aligned already). */
  alignEnd?: boolean;
  /** How the totals row formats this column, when it differs from `type` (e.g. custom). */
  footerType?: ColumnType;
  /** Last column only: stays in view on the right when a wide table scrolls sideways. */
  pinEnd?: boolean;
  /** Optional class for body and totals cells. */
  cellClass?: string;
}

/** `<ng-template appCell="key" let-row>` overrides how one column's cells render. */
@Directive({ selector: 'ng-template[appCell]' })
export class CellTemplate {
  readonly appCell = input.required<string>();
  readonly template = inject(TemplateRef);
}

/** `<ng-template appFooter="key" let-totals>` overrides one column's cell in the totals row. */
@Directive({ selector: 'ng-template[appFooter]' })
export class FooterTemplate {
  readonly appFooter = input.required<string>();
  readonly template = inject(TemplateRef);
}

/** `<ng-template appCard let-row>`: how one row renders as a card below 768px. */
@Directive({ selector: 'ng-template[appCard]' })
export class CardTemplate {
  readonly template = inject(TemplateRef);
}

/**
 * `<ng-template appDetail let-row>`: secondary figures of one row. On desktop a Details button
 * opens them full width below the row; pages place them in their own phone cards.
 */
@Directive({ selector: 'ng-template[appDetail]' })
export class DetailTemplate {
  readonly template = inject(TemplateRef);
}

/**
 * The one table used by feature pages (AGENTS.md: never Optimus UI Table directly), so the
 * table can be swapped in one place. From 768px it renders a table with a sticky first
 * column, header sorting and an optional totals footer; below 768px a list of cards.
 * Sorting is controlled by the page (`sort` in, `sortChange` out) so the mobile sort menu
 * and the desktop headers share one state; rows arrive already sorted. Optimus UI's own
 * sorting is not used: it re-sorts on every new value and reports back, which loops with
 * page-controlled sorting.
 */
@Component({
  selector: 'app-data-table',
  host: {
    '[class.holdings-table]': 'holdingsLayout()',
    '[class.fit-height]': 'fitHeight()',
  },
  imports: [NgTemplateOutlet, TableModule, MoneyPipe, PercentPipe, PlColorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bp.isMobile() && cardTemplate()) {
      <ul class="card-list" [attr.aria-label]="label()">
        @for (row of rows(); track trackKey(row)) {
          <li [attr.data-testid]="rowTestId()?.(row)">
            <ng-container
              [ngTemplateOutlet]="cardTemplate()!.template"
              [ngTemplateOutletContext]="{ $implicit: row }"
            />
          </li>
        } @empty {
          @if (holdingsLayout() || fitHeight()) {
            <li class="empty">{{ emptyMessage() }}</li>
          }
        }
      </ul>
    } @else {
      <div class="table-scroll" [class.with-details]="showDetails()">
        <p-table
          [value]="tableRows()"
          [dataKey]="dataKey()"
          [tableStyle]="{ 'min-width': minWidth() }"
          [pt]="tablePt()"
          [rowHover]="true"
        >
          <ng-template #header>
            <tr>
              @for (col of columns(); track col.key) {
                @if (isSortable(col)) {
                  <th scope="col" [class.num]="isNumeric(col)" [attr.aria-sort]="ariaSort(col)">
                    <button type="button" class="sort-button" (click)="toggleSort(col)">
                      {{ col.header }}
                      <i [class]="'pi ' + sortIcon(col)" aria-hidden="true"></i>
                    </button>
                  </th>
                } @else {
                  <th scope="col" [class.num]="isNumeric(col)" [class.pin-end]="col.pinEnd">
                    <span [class.visually-hidden]="col.hiddenHeader">{{ col.header }}</span>
                  </th>
                }
              }
              @if (showDetails()) {
                <th scope="col">Details</th>
              }
            </tr>
          </ng-template>
          <ng-template #body let-row>
            <tr
              [class.row-clickable]="rowClickable()"
              [attr.data-testid]="rowTestId()?.(row)"
              (click)="openRow(row, $event)"
            >
              @for (col of columns(); track col.key) {
                <td
                  [class]="col.cellClass"
                  [class.num]="isNumeric(col)"
                  [class.pin-end]="col.pinEnd"
                >
                  <ng-container
                    [ngTemplateOutlet]="cell"
                    [ngTemplateOutletContext]="{ $implicit: row, col: col }"
                  />
                </td>
              }
              @if (showDetails()) {
                <td>
                  @if (hasDetail()(row)) {
                    <button
                      type="button"
                      class="detail-toggle"
                      [attr.aria-label]="'Details for ' + detailName()(row)"
                      [attr.aria-expanded]="isOpen(row)"
                      [attr.aria-controls]="isOpen(row) ? detailId(row) : null"
                      (click)="toggleDetail(row)"
                    >
                      Details
                      <i
                        class="pi"
                        [class.pi-chevron-down]="!isOpen(row)"
                        [class.pi-chevron-up]="isOpen(row)"
                        aria-hidden="true"
                      ></i>
                    </button>
                  }
                </td>
              }
            </tr>
            @if (detailTemplate(); as detail) {
              @if (hasDetail()(row) && isOpen(row)) {
                <tr class="detail-row">
                  <td class="detail-cell" [id]="detailId(row)" [attr.colspan]="columnCount()">
                    <div class="detail-panel">
                      <ng-container
                        [ngTemplateOutlet]="detail.template"
                        [ngTemplateOutletContext]="{ $implicit: row }"
                      />
                    </div>
                  </td>
                </tr>
              }
            }
          </ng-template>
          @if (footer(); as totals) {
            <ng-template #footer>
              <tr>
                @for (col of columns(); track col.key; let first = $first) {
                  <td [class]="col.cellClass" [class.num]="isNumeric(col)">
                    @if (footerTemplates().get(col.key); as custom) {
                      <ng-container
                        [ngTemplateOutlet]="custom"
                        [ngTemplateOutletContext]="{ $implicit: totals }"
                      />
                    } @else if (first && valueOf(totals, col) === undefined) {
                      Total
                    } @else if (footerColumn(col); as footerCol) {
                      <ng-container
                        [ngTemplateOutlet]="plainCell"
                        [ngTemplateOutletContext]="{ $implicit: totals, col: footerCol }"
                      />
                    }
                  </td>
                }
                @if (showDetails()) {
                  <td></td>
                }
              </tr>
            </ng-template>
          }
          <ng-template #emptymessage>
            <tr>
              <td [attr.colspan]="columnCount()" class="empty">{{ emptyMessage() }}</td>
            </tr>
          </ng-template>
        </p-table>
      </div>
    }

    <ng-template #cell let-row let-col="col">
      @if (cellTemplates().get(col.key); as custom) {
        <ng-container [ngTemplateOutlet]="custom" [ngTemplateOutletContext]="{ $implicit: row }" />
      } @else {
        <ng-container
          [ngTemplateOutlet]="plainCell"
          [ngTemplateOutletContext]="{ $implicit: row, col: col }"
        />
      }
    </ng-template>

    <ng-template #plainCell let-row let-col="col">
      @switch (col.type) {
        @case ('money') {
          <span class="app-num">{{ num(row, col) | money: currencyOf(row, col) }}</span>
        }
        @case ('pl') {
          <span class="app-num" [appPl]="num(row, col)">
            {{ num(row, col) | money: currencyOf(row, col) : { sign: true } }}
          </span>
        }
        @case ('percent') {
          <span class="app-num" [appPl]="num(row, col)">{{ num(row, col) | percent2 }}</span>
        }
        @case ('units') {
          <span class="app-num">{{ units(num(row, col)) }}</span>
        }
        @case ('date') {
          {{ date(valueOf(row, col)) }}
        }
        @default {
          {{ valueOf(row, col) }}
        }
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .card-list {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    :host(.holdings-table) .card-list {
      gap: 0;
    }
    :host(.holdings-table) .card-list li + li {
      border-block-start: 1px solid var(--app-hairline);
    }
    :host(.holdings-table) :is(th, td):first-child {
      inline-size: var(--holdings-name-width, 16rem);
      min-inline-size: var(--holdings-name-width, 16rem);
    }
    :host(:is(.holdings-table, .fit-height)) :is(th, td) {
      padding-inline: 0.625rem;
    }
    /* End-aligned numbers and start-aligned text share an edge with no natural gap. */
    :host .num + :is(th, td):not(.num) {
      padding-inline-start: 1.625rem;
    }
    @media (min-width: 1024px) and (min-height: 560px) {
      :host(:is(.holdings-table, .fit-height)) {
        flex: 0 1 auto;
        min-block-size: 0;
      }
      :host(:is(.holdings-table, .fit-height)) .table-scroll,
      :host(:is(.holdings-table, .fit-height)) p-table {
        display: block;
        block-size: 100%;
      }
      :host(:is(.holdings-table, .fit-height)) .table-scroll {
        border: 0;
        background: transparent;
      }
    }
    :host(:is(.holdings-table, .fit-height)) td {
      vertical-align: middle;
    }
    th.num .sort-button {
      flex-direction: row-reverse;
    }
    /* A long table scrolls inside its own box (at most the viewport, less the page header) with
       its header row pinned on top and the totals row at the bottom, so the columns stay
       labelled; short tables are unaffected. */
    .table-scroll {
      overflow: hidden;
      border: 1px solid var(--app-hairline);
      border-radius: var(--app-radius-panel);
      background: var(--app-bg);
    }
    th,
    td {
      text-align: start;
      white-space: nowrap;
    }
    /* Dates stay in the UI font; equal-width digits line them up down a column. */
    td {
      font-variant-numeric: tabular-nums;
    }
    .row-clickable {
      cursor: pointer;
    }
    th {
      font-size: var(--app-size-label);
      font-weight: var(--app-weight-semibold);
    }
    th.num,
    td.num {
      text-align: end;
    }
    .sort-button {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-height: 2rem;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      font-weight: var(--app-weight-semibold);
      cursor: pointer;
    }
    .sort-button:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
    }
    .sort-button .pi {
      font-size: var(--p-datatable-sort-icon-size);
      color: var(--app-text-muted);
    }
    th[aria-sort] .sort-button .pi {
      color: var(--p-primary-color);
    }
    /* Sticky first column so the name stays visible while scrolling sideways. */
    th:first-child,
    td:first-child {
      position: sticky;
      inset-inline-start: 0;
      z-index: 1;
      white-space: normal;
      min-width: var(--table-first-column-min-width, 16rem);
      max-width: 28rem;
    }
    .pin-end {
      position: sticky;
      inset-inline-end: 0;
      z-index: 1;
      border-inline-start: 1px solid var(--app-hairline);
    }
    td.pin-end {
      background: inherit;
    }
    /* Only tables show it: the same height (2rem and two borders) as the row actions on MF and Stocks keeps rows level. */
    .detail-toggle {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      min-height: calc(2rem + 2px);
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    .detail-toggle .pi {
      font-size: 0.75rem;
      color: var(--app-text-muted);
    }
    .detail-toggle:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: 2px;
      border-radius: 0.25rem;
    }
    .table-scroll.with-details {
      container-type: inline-size;
    }
    .detail-row > .detail-cell:first-child {
      position: static;
      max-width: none;
      padding: 0;
      background: var(--app-bg-soft);
    }
    /* Stays in view when a wide table is scrolled sideways. */
    .detail-panel {
      position: sticky;
      inset-inline-start: 0;
      box-sizing: border-box;
      inline-size: 100cqi;
      padding: 1rem;
    }
    .empty {
      padding: 1.5rem;
      text-align: center;
      color: var(--app-text-body);
    }
  `,
})
export class DataTable<T extends object> {
  protected readonly bp = inject(BreakpointService);

  readonly rows = input.required<readonly T[]>();
  readonly columns = input.required<readonly Column<T>[]>();
  readonly holdingsLayout = input(false);
  /** Cap desktop scrolling at the available space while keeping short tables compact. */
  readonly fitHeight = input(false);
  /** Accessible name of the table or list. */
  readonly label = input.required<string>();
  readonly dataKey = input('id');
  /** Totals row: values by column key. The first column shows "Total" when it has none. */
  readonly footer = input<Record<string, unknown> | null>(null);
  readonly sort = input<Sort | null>(null);
  readonly emptyMessage = input('Nothing matches.');
  readonly minWidth = input('48rem');
  readonly rowClickable = input(false);
  /** Optional `data-testid` of each row, on the table row and on the phone card alike. */
  readonly rowTestId = input<(row: T) => string>();
  /** With `appDetail`: which rows have details, and how the Details button names each row. */
  readonly hasDetail = input<(row: T) => boolean>(() => true);
  readonly detailName = input<(row: T) => string>(() => 'this row');
  readonly sortChange = output<Sort>();
  readonly rowOpen = output<T>();

  protected readonly cardTemplate = contentChild(CardTemplate);
  protected readonly detailTemplate = contentChild(DetailTemplate);
  private readonly openDetails = signal<ReadonlySet<unknown>>(new Set());
  protected readonly showDetails = computed(
    () => !!this.detailTemplate() && this.rows().some(this.hasDetail()),
  );
  protected readonly columnCount = computed(
    () => this.columns().length + (this.showDetails() ? 1 : 0),
  );
  private readonly cellDirectives = contentChildren(CellTemplate);
  private readonly footerDirectives = contentChildren(FooterTemplate);
  protected readonly footerTemplates = computed(
    () => new Map(this.footerDirectives().map((d) => [d.appFooter(), d.template])),
  );
  protected readonly cellTemplates = computed(
    () => new Map(this.cellDirectives().map((d) => [d.appCell(), d.template])),
  );
  /** p-table takes a mutable array; hand it a copy so the page's array stays untouched. */
  protected readonly tableRows = computed(() => [...this.rows()]);
  protected readonly tablePt = computed<TablePassThrough>(() => ({
    table: { 'aria-label': this.label() },
    tableContainer: {
      class: 'app-table-scroll-area',
      tabindex: '0',
      role: 'region',
      'aria-label': this.label() + ' scroll area',
    },
    thead: 'app-table-header',
    tbody: 'app-table-body',
    tfoot: 'app-table-totals',
  }));

  protected openRow(row: T, event: MouseEvent): void {
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('button, a, input, select, textarea, details')
    ) {
      return;
    }
    if (this.rowClickable()) this.rowOpen.emit(row);
  }

  protected isOpen(row: T): boolean {
    return this.openDetails().has(this.trackKey(row));
  }

  protected toggleDetail(row: T): void {
    const key = this.trackKey(row);
    this.openDetails.update((open) => {
      const next = new Set(open);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  protected detailId(row: T): string {
    return 'detail-' + String(this.trackKey(row));
  }

  protected trackKey(row: T): unknown {
    return (row as Record<string, unknown>)[this.dataKey()];
  }

  protected valueOf(row: object, col: Column<T>): unknown {
    return (row as Record<string, unknown>)[col.key];
  }

  /** The column as the totals row formats it, or null when it has no total. */
  protected footerColumn(col: Column<T>): Column<T> | null {
    const type = col.footerType ?? col.type;
    const totals = this.footer();
    if (!totals || type === 'custom' || totals[col.key] === undefined) return null;
    return { ...col, type };
  }

  protected currencyOf(row: T, col: Column<T>): Currency {
    const currency = col.currency ?? 'INR';
    return typeof currency === 'function' ? currency(row) : currency;
  }

  protected isSortable(col: Column<T>): boolean {
    return col.sortable ?? col.type !== 'custom';
  }

  protected isNumeric(col: Column<T>): boolean {
    return col.alignEnd || ['money', 'pl', 'percent', 'units'].includes(col.type ?? 'text');
  }

  protected num(row: object, col: Column<T>): number | null {
    const value = this.valueOf(row, col);
    return typeof value === 'number' ? value : null;
  }

  protected units(value: number | null): string {
    return formatUnits(value);
  }

  protected date(value: unknown): string {
    return formatDate(value as string | null);
  }

  protected ariaSort(col: Column<T>): 'ascending' | 'descending' | null {
    const sort = this.sort();
    if (sort?.key !== col.key) return null;
    return sort.order === 1 ? 'ascending' : 'descending';
  }

  protected sortIcon(col: Column<T>): string {
    const sort = this.sort();
    if (sort?.key !== col.key) return 'pi-sort-alt';
    return sort.order === 1 ? 'pi-sort-amount-up-alt' : 'pi-sort-amount-down';
  }

  /** Same column flips the order; a new column starts descending for numbers. */
  protected toggleSort(col: Column<T>): void {
    const sort = this.sort();
    let order: 1 | -1;
    if (sort?.key === col.key) {
      order = sort.order === 1 ? -1 : 1;
    } else {
      order = this.isNumeric(col) ? -1 : 1;
    }
    this.sortChange.emit({ key: col.key, order });
  }
}
