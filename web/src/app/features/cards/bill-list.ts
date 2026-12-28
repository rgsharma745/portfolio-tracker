import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TagModule } from '@openng/optimus-ui/tag';
import { formatDate } from '../../shared/format/number';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { CardMark } from './card-mark';
import { dueLabel } from '../../shared/format/due-label';
import { BillRow, STATUS_LABEL, STATUS_SEVERITY } from './bill-rows';

/**
 * Bills as a table (from 768px) or cards with a large Mark paid button (mobile).
 * Rows arrive sorted (overdue first, paid last).
 */
@Component({
  selector: 'app-bill-list',
  imports: [
    NgTemplateOutlet,
    CardMark,
    ButtonModule,
    TagModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    MoneyPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #billActions let-row>
      <div class="bill-actions">
        @if (row.amount === null) {
          <button
            pButton
            type="button"
            size="small"
            [attr.aria-label]="'Enter amount for ' + row.name + ' bill'"
            (click)="edit.emit(row)"
          >
            <i class="pi pi-plus" aria-hidden="true"></i>
            Enter amount
          </button>
        } @else {
          @if (canPay(row)) {
            <button
              pButton
              type="button"
              size="small"
              class="pay"
              [disabled]="paying() !== null"
              [attr.aria-label]="'Mark paid: ' + row.name"
              (click)="markPaid.emit(row)"
            >
              <i class="pi pi-check" aria-hidden="true"></i>
              {{ paying() === row.id ? 'Saving…' : 'Mark paid' }}
            </button>
          }
          <button
            pButton
            type="button"
            size="small"
            severity="secondary"
            [disabled]="paying() === row.id"
            [attr.aria-label]="'Edit ' + row.name + ' bill'"
            (click)="edit.emit(row)"
          >
            <i class="pi pi-pencil" aria-hidden="true"></i>
            Edit
          </button>
        }
      </div>
    </ng-template>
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
            <strong class="app-num app-list-value" [class.overdue]="row.status === 'overdue'">{{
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
          <ng-container *ngTemplateOutlet="billActions; context: { $implicit: row }" />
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
                <span class="muted missing-amount">Not entered</span>
              } @else {
                <span class="bill-amount" [class.overdue]="row.status === 'overdue'">
                  <span class="app-num app-account-value">{{
                    (row.status === 'paid' ? row.amount : row.balance) | money
                  }}</span>
                  @if (row.status === 'partial' || (row.status === 'overdue' && row.paid > 0)) {
                    <span class="muted">
                      left of <span class="app-num">{{ row.amount | money }}</span></span
                    >
                  }
                </span>
              }
              @if (row.bill.notes) {
                <span class="note-text">{{ row.bill.notes }}</span>
              }
            </div>
            <ng-container *ngTemplateOutlet="billActions; context: { $implicit: row }" />
          </article>
        </ng-template>
      </app-data-table>
    }
  `,
  styles: `
    .muted {
      font-weight: var(--app-weight-regular);
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
    :host {
      display: block;
      min-width: 0;
      --table-first-column-min-width: 11rem;
    }
    .empty-bills {
      padding: 1.5rem 0.75rem;
      margin: 0;
      text-align: center;
      color: var(--app-text-body);
      border: 1px dashed var(--app-hairline);
      border-radius: var(--app-radius-panel);
    }
    .card-identity {
      display: flex;
      align-items: center;
      gap: 0.625rem;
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
      font-size: var(--app-size-support);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bill-card {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      padding: 0.875rem;
    }
    .bill-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .bill-name {
      font-weight: var(--app-weight-semibold);
      overflow-wrap: anywhere;
    }
    .bill-figures {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 0.25rem 0.75rem;
      padding-block-start: 0.5rem;
      border-block-start: 1px solid var(--app-hairline);
    }
    .bill-figures .note-text {
      grid-column: 1 / -1;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .bill-amount {
      display: grid;
      text-align: end;
      margin-inline-start: auto;
      overflow-wrap: anywhere;
    }
    .missing-amount {
      text-align: end;
    }
    .bill-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.375rem;
    }
    .bill-actions button {
      padding-inline: 0.5rem;
      gap: 0.375rem;
      white-space: nowrap;
    }
    .bill-actions i {
      font-size: var(--app-size-label);
    }
    @media (width < 768px) {
      .bill-actions {
        gap: 0.5rem;
      }
      .bill-actions button {
        min-height: 2.75rem;
        padding-inline: 0.875rem;
        font-size: 1rem;
      }
      .bill-actions button:only-child,
      .pay {
        flex: 1;
      }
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
