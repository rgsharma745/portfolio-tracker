import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { AutoFocus } from '@openng/optimus-ui/autofocus';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { PaginatorModule } from '@openng/optimus-ui/paginator';
import { mfPositionKey, mfTradeTotals } from '../../core/calc/mf-transactions';
import { MfTransaction, MfTransactionsService } from '../../core/data/mf-transactions.service';
import { formatPercent } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { closeOnBack } from '../../shared/ui/close-on-back';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { MfRow } from './mf-rows';
import { transactionLabel, transactionSide } from './mf-transaction-label';

export const TRANSACTIONS_PER_PAGE = 10;

/** One fund's folio figures and its imported transactions, newest first, a page at a time. */
@Component({
  selector: 'app-mf-transactions-dialog',
  imports: [
    AutoFocus,
    ButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DialogModule,
    ErrorState,
    ListSkeleton,
    MoneyPipe,
    PaginatorModule,
    PlColorDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mf-transactions-dialog.html',
  styleUrl: './mf-transactions-dialog.scss',
})
export class MfTransactionsDialog {
  protected readonly ledger = inject(MfTransactionsService);
  protected readonly bp = inject(BreakpointService);

  /** The fund to show; null keeps the dialog closed. */
  readonly row = input.required<MfRow | null>();
  readonly folioXirr = input<number | null>(null);
  readonly closed = output<void>();
  readonly edit = output<MfRow>();

  protected readonly perPage = TRANSACTIONS_PER_PAGE;
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly transactions = computed<readonly MfTransaction[]>(() => {
    const row = this.row();
    if (!row?.folio) return [];
    const position = mfPositionKey(row.holding);
    return this.ledger.transactions().filter((t) => mfPositionKey(t) === position);
  });
  protected readonly totals = computed(() =>
    mfTradeTotals(this.ledger.error() ? [] : this.transactions()),
  );
  protected readonly paged = computed(() => this.transactions().length > this.perPage);
  /** Index of the first row on the page: back to 0 for another fund, kept across a refresh. */
  protected readonly first = linkedSignal<{ id?: string; count: number }, number>({
    source: () => ({ id: this.row()?.id, count: this.transactions().length }),
    computation: ({ id, count }, previous) => {
      if (!previous || previous.source.id !== id) return 0;
      const lastPage = Math.max(0, Math.ceil(count / this.perPage) - 1);
      return Math.min(previous.value, lastPage * this.perPage);
    },
  });
  protected readonly page = computed(() =>
    this.transactions().slice(this.first(), this.first() + this.perPage),
  );

  protected readonly columns: Column<MfTransaction>[] = [
    { key: 'transaction_date', header: 'Date', type: 'date', sortable: false },
    { key: 'transaction_type', header: 'Transaction', type: 'custom' },
    { key: 'transaction_side', header: 'Buy/Sell', type: 'custom' },
    { key: 'amount', header: 'Amount', type: 'custom', alignEnd: true },
    { key: 'units', header: 'Units', type: 'units', sortable: false },
    { key: 'nav', header: 'NAV', type: 'custom', alignEnd: true },
  ];

  protected readonly label = transactionLabel;
  protected readonly side = transactionSide;
  protected readonly date = formatDate;

  constructor() {
    closeOnBack(
      () => this.row() !== null,
      () => {
        this.closed.emit();
        return true;
      },
    );
  }

  protected units(value: number): string {
    return formatUnits(value);
  }

  protected xirr(value: number | null): string {
    return value === null ? '—' : formatPercent(value * 100);
  }

  /** Buy/Sell gives the direction, so the amount has no sign. */
  protected amount(value: number | null): number | null {
    return value === null ? null : Math.abs(value);
  }

  protected showPage(first: number): void {
    const list = this.list()?.nativeElement;
    if (list) {
      // A short last page keeps the height, so the centered dialog and its pager stay put.
      if (!this.bp.isMobile()) list.style.minBlockSize = `${list.offsetHeight}px`;
      const body = list.closest('.p-dialog-content');
      if (body) body.scrollTop = 0;
    }
    this.first.set(first);
  }
}
