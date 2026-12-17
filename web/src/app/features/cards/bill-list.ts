import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TagModule } from '@openng/optimus-ui/tag';
import { formatDate } from '../../shared/format/number';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { CardMark } from './card-mark';
import { BillRow, STATUS_LABEL, STATUS_SEVERITY, dueLabel } from './bill-rows';

/**
 * Bills as a table (from 768px) or cards with a large Mark paid button (mobile).
 * Rows arrive sorted (overdue first, paid last).
 */
@Component({
  selector: 'app-bill-list',
  imports: [CardMark, ButtonModule, TagModule, CardTemplate, CellTemplate, DataTable, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!rows().length) {
      <p class="empty-bills">{{ emptyMessage() }}</p>
    } @else {
      <app-data-table
        [label]="label()"
        [rows]="rows()"
        [columns]="columns"
        [emptyMessage]="emptyMessage()"
        minWidth="64rem"
      >
        <ng-template appCell="name" let-row>
          <div class="card-identity">
            <app-card-mark [cardId]="row.bill.card_id" />
            <div class="name-cell">
              <span class="name-title">{{ row.name }}</span>
              <span class="name-tags">
                @if (showPortfolio()) {
                  <p-tag [value]="row.portfolio" severity="secondary" />
                }
                @if (row.bill.notes) {
                  <span class="note-text" [title]="row.bill.notes">{{ row.bill.notes }}</span>
                }
              </span>
            </div>
          </div>
        </ng-template>
        <ng-template appCell="balance" let-row>
          @if (row.amount === null) {
            <span class="muted">—</span>
          } @else {
            <strong class="app-num" [class.overdue]="row.status === 'overdue'">{{
              row.balance | money
            }}</strong>
          }
        </ng-template>
        <ng-template appCell="amount" let-row>
          @if (row.amount === null) {
            <span class="muted">Not entered</span>
          } @else {
            <span class="app-num">{{ row.amount | money }}</span>
          }
        </ng-template>
        <ng-template appCell="dueDate" let-row>
          <span class="due">
            {{ date(row.dueDate) }}
            @if (row.status !== 'paid') {
              <span class="muted" [class.overdue]="row.status === 'overdue'">{{ due(row) }}</span>
            }
          </span>
        </ng-template>
        <ng-template appCell="status" let-row>
          <p-tag [value]="statusText(row)" [severity]="severity(row)" />
        </ng-template>
        <ng-template appCell="actions" let-row>
          <div class="row-actions">
            @if (canPay(row)) {
              <button
                pButton
                type="button"
                size="small"
                [disabled]="paying() === row.id"
                [attr.aria-label]="'Mark paid: ' + row.name"
                (click)="markPaid.emit(row)"
              >
                Mark paid
              </button>
            }
            @if (row.amount === null) {
              <button
                pButton
                type="button"
                size="small"
                severity="secondary"
                [attr.aria-label]="'Enter amount for ' + row.name + ' bill'"
                (click)="edit.emit(row)"
              >
                Enter amount
              </button>
            } @else {
              <button
                pButton
                type="button"
                iconOnly
                rounded
                text
                severity="secondary"
                [attr.aria-label]="'Edit ' + row.name + ' bill'"
                (click)="edit.emit(row)"
              >
                <i class="pi pi-pencil" aria-hidden="true"></i>
              </button>
            }
          </div>
        </ng-template>
        <ng-template appCard let-row>
          <article class="app-card bill-card" [attr.aria-label]="row.name + ' bill'">
            <div class="bill-top">
              <div class="card-identity">
                <app-card-mark [cardId]="row.bill.card_id" />
                <div class="name-cell">
                  <span class="bill-name">{{ row.name }}</span>
                  @if (showPortfolio()) {
                    <span class="muted">{{ row.portfolio }}</span>
                  }
                </div>
              </div>
              <p-tag [value]="statusText(row)" [severity]="severity(row)" />
            </div>
            <div class="bill-figures">
              <div class="due">
                <span class="muted">Due {{ date(row.dueDate) }}</span>
                @if (row.status !== 'paid') {
                  <span class="muted" [class.overdue]="row.status === 'overdue'">{{
                    due(row)
                  }}</span>
                }
              </div>
              @if (row.amount === null) {
                <span class="muted">Not entered</span>
              } @else {
                <span class="bill-amount" [class.overdue]="row.status === 'overdue'">
                  <span class="app-num">{{
                    (row.status === 'paid' ? row.amount : row.balance) | money
                  }}</span>
                  @if (row.status === 'partial' || (row.status === 'overdue' && row.paid > 0)) {
                    <span class="muted"> left of {{ row.amount | money }}</span>
                  }
                </span>
              }
              @if (row.bill.notes) {
                <span class="note-text">{{ row.bill.notes }}</span>
              }
            </div>
            <div class="bill-actions">
              @if (canPay(row)) {
                <button
                  pButton
                  type="button"
                  class="pay"
                  [disabled]="paying() === row.id"
                  [attr.aria-label]="'Mark paid: ' + row.name"
                  (click)="markPaid.emit(row)"
                >
                  <i class="pi pi-check" aria-hidden="true"></i>
                  Mark paid
                </button>
              }
              <button
                pButton
                type="button"
                severity="secondary"
                [attr.aria-label]="
                  (row.amount === null ? 'Enter amount for ' : 'Edit ') + row.name + ' bill'
                "
                (click)="edit.emit(row)"
              >
                {{ row.amount === null ? 'Enter amount' : 'Edit' }}
              </button>
            </div>
          </article>
        </ng-template>
      </app-data-table>
    }
  `,
  styles: `
    .muted {
      color: var(--app-text-muted);
      font-size: 13px;
    }
    :host {
      display: block;
      min-width: 0;
      --table-first-column-min-width: 12rem;
    }
    .empty-bills {
      padding: 24px 12px;
      margin: 0;
      text-align: center;
      color: var(--app-text-body);
      border: 1px dashed var(--app-hairline);
      border-radius: var(--app-radius-panel);
    }
    .card-identity {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .name-cell {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .name-tags:empty {
      display: none;
    }
    .overdue {
      color: var(--app-down);
    }
    .due {
      display: flex;
      flex-direction: column;
    }
    .note-text {
      max-width: 16rem;
      overflow: hidden;
      color: var(--app-text-muted);
      font-size: 13px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bill-card {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 14px;
    }
    .bill-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .bill-name {
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .bill-figures {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 12px;
      padding-block-start: 8px;
      border-block-start: 1px solid var(--app-hairline);
    }
    .bill-figures .note-text {
      flex-basis: 100%;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .bill-amount {
      display: grid;
      text-align: end;
      margin-inline-start: auto;
      overflow-wrap: anywhere;
      font-size: 1.25rem;
      font-weight: 500;
    }
    .bill-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .bill-actions button {
      min-height: 44px;
    }
    .bill-actions button:only-child,
    .pay {
      flex: 1;
    }
  `,
})
export class BillList {
  readonly rows = input.required<readonly BillRow[]>();
  readonly label = input.required<string>();
  readonly today = input.required<string>();
  readonly showPortfolio = input(false);
  readonly paying = input<string | null>(null);
  readonly emptyMessage = input('No bills.');
  readonly markPaid = output<BillRow>();
  readonly edit = output<BillRow>();

  protected readonly columns: Column<BillRow>[] = [
    { key: 'name', header: 'Card', type: 'custom', sortable: false },
    { key: 'amount', header: 'Amount', type: 'custom', alignEnd: true },
    { key: 'paid', header: 'Paid', type: 'money', sortable: false },
    { key: 'balance', header: 'Balance', type: 'money', sortable: false },
    { key: 'dueDate', header: 'Due', type: 'custom' },
    { key: 'status', header: 'Status', type: 'custom' },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ];

  protected statusText(row: BillRow): string {
    return STATUS_LABEL[row.status];
  }

  protected severity(row: BillRow): (typeof STATUS_SEVERITY)[keyof typeof STATUS_SEVERITY] {
    return STATUS_SEVERITY[row.status];
  }

  protected canPay(row: BillRow): boolean {
    return row.amount !== null && row.balance > 0;
  }

  protected date(value: string): string {
    return formatDate(value);
  }

  protected due(row: BillRow): string {
    return dueLabel(row.dueDate, this.today());
  }
}
