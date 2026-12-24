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
import { localIsoDate } from '../../core/calc/common';
import { MfTermSplit, mfTermSplit, mfTermTax } from '../../core/calc/mf-holding-term';
import { mfPaid, mfPositionKey, mfTradeTotals } from '../../core/calc/mf-transactions';
import { HoldingsService } from '../../core/data/holdings.service';
import { MfTransaction, MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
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
  private readonly holdings = inject(HoldingsService);
  private readonly portfolios = inject(PortfolioService);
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
  /** Long- and short-term units still held; null when there is nothing to split. */
  protected readonly terms = computed<MfTermSplit | null>(() => {
    const row = this.row();
    if (!row || row.units <= 0 || this.ledger.error() || !this.ledger.loaded()) return null;
    const rows = this.transactions();
    if (rows.length === 0) return null;
    const category =
      this.holdings.navs().find((nav) => nav.scheme_code === row.code)?.category ?? null;
    return mfTermSplit(row.holding, rows, category, row.nav, localIsoDate());
  });
  /** Income tax slab of the fund's portfolio, in percent; null when not set. */
  private readonly slab = computed(() => {
    const id = this.row()?.holding.portfolio_id;
    return this.portfolios.portfolios().find((p) => p.id === id)?.tax_slab ?? null;
  });
  protected readonly termFigures = computed(() => {
    const terms = this.terms();
    if (!terms) return [];
    // Zeros would read as an answer when no unit could be placed.
    const known = terms.long.units + terms.short.units > 0;
    const tax = mfTermTax(terms, this.slab());
    return [
      { label: 'Long Term', term: terms.long, taxLabel: 'LTCG', tax: tax.long },
      { label: 'Short Term', term: terms.short, taxLabel: 'STCG', tax: tax.short },
    ].map(({ label, term, taxLabel, tax }) => ({
      label,
      taxLabel,
      units: known ? term.units : null,
      pl: known ? term.pl : null,
      slab: known && tax === 'slab',
      tax: known && tax !== 'slab' ? tax : null,
    }));
  });
  protected readonly termNotes = computed(() => {
    const terms = this.terms();
    if (!terms) return [];
    const { type, history, mismatch } = terms.unsplit;
    const notes: string[] = [];
    if (type > 0) {
      notes.push(
        `${formatUnits(type)} units are not split: they were held over 12 months and this fund’s type is unclear.`,
      );
    }
    if (history > 0) {
      notes.push(
        `${formatUnits(history)} units are not split: their purchase date is not in the imported history.`,
      );
    }
    if (mismatch > 0) {
      notes.push(
        'The units are not split: the imported history does not match the units you hold.',
      );
    }
    if (terms.costDiffers) {
      notes.push(
        'The two figures do not add up to Absolute P&L: the imported purchases cost a different amount from Invested.',
      );
    }
    const tax = taxNote(terms, this.slab());
    if (tax) notes.push(tax);
    return notes;
  });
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
  /** Buy/Sell gives the direction, so the amount has no sign. */
  protected readonly paid = mfPaid;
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

  protected units(value: number | null): string {
    return formatUnits(value);
  }

  protected xirr(value: number | null): string {
    return value === null ? '—' : formatPercent(value * 100);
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

/** What the tax estimate covers; null when there is no gain to tax. */
function taxNote(
  { type, long, short, oldEquity }: MfTermSplit,
  slab: number | null,
): string | null {
  const longGain = (long.pl ?? 0) > 0;
  const shortGain = (short.pl ?? 0) > 0;
  if (!longGain && !shortGain) return null;
  const parts = ['Estimated tax if sold today, before cess and surcharge.'];
  if (longGain && (type === 'equity' || type === 'unclear')) {
    parts.push('The ₹1.25 lakh yearly exemption for equity funds is not deducted.');
  }
  if (longGain && oldEquity) {
    parts.push('Tax may be lower on units bought before February 2018.');
  }
  if (shortGain && type === 'unclear') {
    parts.push('Short-term tax is not estimated because this fund’s type is unclear.');
  } else if (shortGain && type !== 'equity') {
    parts.push(
      slab === null
        ? 'Short-term gains on this fund are taxed at the income slab rate. Set this portfolio’s slab in Settings to see an amount.'
        : `Short-term gains on this fund use this portfolio’s ${slab}% income tax slab.`,
    );
  }
  return parts.join(' ');
}
