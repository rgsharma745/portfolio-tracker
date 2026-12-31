import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { expenseYear } from '../../core/calc/expenses';
import { MISSING, formatShare } from '../../shared/format/money';
import { formatMonth } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { MoneyPipe } from '../../shared/ui/money.pipe';

type YearReport = ReturnType<typeof expenseYear>;
type MonthRow = YearReport['months'][number];

/** Columns of the months, also for the page's Sort menu. */
export const YEAR_COLUMNS: Column<MonthRow>[] = [
  { key: 'month', header: 'Month', type: 'custom', sortable: true },
  { key: 'income', header: 'Income', type: 'money' },
  { key: 'spent', header: 'Spent', type: 'money' },
  { key: 'saved', header: 'Saved', type: 'custom', sortable: true, alignEnd: true },
  { key: 'savingsRate', header: 'Savings rate', type: 'custom', sortable: true, alignEnd: true },
];

/** One calendar year: January to December, then the totals per category. */
@Component({
  selector: 'app-year-panel',
  imports: [CardTemplate, CellTemplate, DataTable, FooterTemplate, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-data-table
      [label]="'Months of ' + year()"
      dataKey="month"
      [rows]="months()"
      [columns]="columns"
      [sort]="sort()"
      (sortChange)="sortChange.emit($event)"
      [footer]="totals()"
      [rowClickable]="true"
      (rowOpen)="openMonth.emit($event.month)"
      minWidth="38rem"
    >
      <ng-template appCell="month" let-row>
        <button type="button" class="detail-link" (click)="openMonth.emit(row.month)">
          {{ row.label }} <i class="pi pi-angle-right" aria-hidden="true"></i>
        </button>
      </ng-template>
      <ng-template appCell="saved" let-row>
        <span class="app-num" [class.app-down]="row.saved < 0">{{ row.saved | money }}</span>
      </ng-template>
      <ng-template appCell="savingsRate" let-row>
        <span class="app-num">{{ rate(row.savingsRate) }}</span>
      </ng-template>
      <ng-template appFooter="saved" let-t>
        <span class="app-num" [class.app-down]="t.saved < 0">{{ t.saved | money }}</span>
      </ng-template>
      <ng-template appFooter="savingsRate" let-t>
        <span class="app-num">{{ rate(t.savingsRate) }}</span>
      </ng-template>
      <ng-template appCard let-row>
        <button type="button" class="app-card app-ledger-card" (click)="openMonth.emit(row.month)">
          <span class="entry-top">
            <span>{{ row.label }}</span>
            <span class="card-amount">
              @if (row.count) {
                <span class="app-num">{{ row.spent | money }}</span>
              } @else {
                <span class="muted">No entries</span>
              }
              <i class="pi pi-angle-right" aria-hidden="true"></i>
            </span>
          </span>
          @if (row.count) {
            <span class="year-lines">
              <span class="year-line"
                >Income <span class="app-num">{{ row.income | money }}</span></span
              >
              <span class="year-line"
                >Saved
                <span class="app-num" [class.app-down]="row.saved < 0"
                  >{{ row.saved | money }}
                  @if (row.savingsRate !== null) {
                    ({{ rate(row.savingsRate) }})
                  }
                </span></span
              >
            </span>
          }
        </button>
      </ng-template>
    </app-data-table>

    <section aria-labelledby="year-categories-title">
      <h2 class="section-title" id="year-categories-title">By category</h2>
      <app-data-table
        [label]="'Totals by category, ' + year()"
        [rows]="report().categories"
        [columns]="categoryColumns"
        [fitHeight]="true"
        [emptyMessage]="'No entries for ' + year() + '.'"
        minWidth="32rem"
      >
        <ng-template appCell="kind" let-row>{{
          row.kind === 'income' ? 'Income' : 'Expense'
        }}</ng-template>
        <ng-template appCell="share" let-row>
          <span class="app-num">{{ rate(row.share) }}</span>
        </ng-template>
        <ng-template appCard let-row>
          <div class="app-card app-ledger-card">
            <div class="entry-top">
              <span>{{ row.name }}</span>
              <span class="app-num" [class.app-up]="row.kind === 'income'">{{
                row.total | money: 'INR' : { sign: row.kind === 'income' }
              }}</span>
            </div>
            <div class="entry-meta">
              <span
                >{{ rate(row.share) }} of {{ row.kind === 'income' ? 'income' : 'spending' }}</span
              >
              <span>{{ row.count }} {{ row.count === 1 ? 'entry' : 'entries' }}</span>
            </div>
          </div>
        </ng-template>
      </app-data-table>
    </section>
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1.5rem;
    }
    section {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.75rem;
    }
    app-data-table {
      --table-first-column-min-width: 9rem;
    }
    .card-amount {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
    }
    .muted {
      color: var(--app-text-muted);
      font-weight: var(--app-weight-regular);
    }
  `,
})
export class YearPanel {
  readonly year = input.required<number>();
  readonly report = input.required<YearReport>();
  readonly sort = input.required<Sort>();
  readonly sortChange = output<Sort>();
  /** First day of the month chosen. */
  readonly openMonth = output<string>();

  protected readonly columns = YEAR_COLUMNS;
  protected readonly categoryColumns: Column<YearReport['categories'][number]>[] = [
    { key: 'name', header: 'Category', sortable: false },
    { key: 'kind', header: 'Type', type: 'custom' },
    { key: 'total', header: 'Total', type: 'money', sortable: false },
    { key: 'share', header: 'Share', type: 'custom', alignEnd: true },
    { key: 'count', header: 'Entries', type: 'units', sortable: false },
  ];
  protected readonly totals = computed(() => ({ ...this.report().totals }));
  protected readonly months = computed(() =>
    sortRows(this.report().months, this.sort()).map((row) => ({
      ...row,
      label: formatMonth(row.month).split(' ')[0],
    })),
  );

  protected rate(value: number | null): string {
    return value === null ? MISSING : formatShare(value);
  }
}
