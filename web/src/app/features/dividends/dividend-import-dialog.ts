import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { MessageModule } from '@openng/optimus-ui/message';
import { DividendsService } from '../../core/data/dividends.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
import { formatMoney } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { CsvImportFields } from '../../shared/ui/csv-import-fields';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import {
  IMPORT_CHECK_COLUMN,
  IMPORT_STATUS_COLUMN,
  ImportCheck,
  ImportChoices,
  ImportPick,
  choicesForPick,
  importPicks,
  withImportChoice,
} from '../../shared/ui/import-check';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { QuickSelect } from '../../shared/ui/quick-select';
import {
  DIVIDEND_TEMPLATE,
  DividendCsv,
  PlannedDividend,
  parseDividendCsv,
  planDividendImport,
  toDividendInputs,
} from './dividend-import';

const MAX_BYTES = 1024 * 1024;

interface ImportForm {
  portfolioId: string | null;
  csv: DividendCsv | null;
  /** Ticks changed by hand, by position in the file. */
  choices: ImportChoices<number>;
}

/** Dividend actions › Import CSV: choose a portfolio and file, review the rows, import. */
@Component({
  selector: 'app-dividend-import-dialog',
  imports: [
    ButtonModule,
    MessageModule,
    MoneyPipe,
    CardTemplate,
    CellTemplate,
    CsvImportFields,
    DataTable,
    EditDialog,
    ImportCheck,
    QuickSelect,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dividend-import-dialog.html',
  styleUrl: './dividend-import-dialog.scss',
})
export class DividendImportDialog {
  private readonly dividends = inject(DividendsService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);

  protected readonly dialog = new DialogForm<ImportForm>('Dividend import');
  protected readonly reading = signal(false);
  protected readonly fileError = signal('');

  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );
  protected readonly plan = computed(() => {
    const { portfolioId, csv, choices } = this.dialog.form();
    return planDividendImport(csv?.rows ?? [], this.dividends.entries(), portfolioId, choices);
  });
  protected readonly importCount = computed(() => this.plan().filter((row) => row.included).length);
  protected readonly saveLabel = computed(() => {
    const count = this.importCount();
    return count ? `Import ${dividendCount(count)}` : 'Import dividends';
  });
  protected readonly status = computed(() => {
    if (this.reading()) return 'Reading CSV…';
    if (!this.plan().length) return '';
    const left = this.plan().length - this.importCount();
    const ready = `${dividendCount(this.importCount())} ready to import.`;
    return left ? `${ready} ${left} not ticked.` : ready;
  });

  protected readonly isIndmoney = computed(() => this.dialog.form().csv?.source === 'indmoney');
  /** Says how many rows were too small to have an amount, or '' for none. */
  protected readonly zeroRowsNote = computed(() => {
    const count = this.dialog.form().csv?.zeroRows ?? 0;
    if (!count) return '';
    return count === 1
      ? '1 row with a zero amount is left out.'
      : `${count} rows with a zero amount are left out.`;
  });

  /** Status needs a portfolio to compare with; dollars show only when the file has some. */
  protected readonly picks = computed(() => importPicks(this.plan().map((row) => row.saved)));
  protected readonly columns = computed<Column<PlannedDividend>[]>(() => [
    IMPORT_CHECK_COLUMN,
    { key: 'symbol', header: 'Symbol', type: 'custom' },
    // INDmoney's rows are all US
    ...(this.isIndmoney() ? [] : [{ key: 'market', header: 'Market', type: 'custom' as const }]),
    { key: 'paid_on', header: 'Date received', type: 'custom' },
    { key: 'amount_inr', header: 'Amount (₹)', type: 'custom', alignEnd: true },
    ...(this.plan().some((row) => row.amount_usd !== null)
      ? [{ key: 'amount_usd', header: 'Amount ($)', type: 'custom' as const, alignEnd: true }]
      : []),
    ...(this.isIndmoney()
      ? [
          { key: 'after_tax', header: 'After tax', type: 'custom' as const, alignEnd: true },
          { key: 'exchange_rate', header: '₹ per $', type: 'units' as const, sortable: false },
        ]
      : []),
    ...(this.dialog.form().portfolioId ? [IMPORT_STATUS_COLUMN] : []),
  ]);
  protected readonly formatDate = formatDate;
  protected readonly formatUnits = formatUnits;

  show(): void {
    const active = this.portfolios.active();
    const only = active.length === 1 ? active[0].id : null;
    this.fileError.set('');
    this.dialog.show({
      portfolioId: this.portfolios.scope() ?? only,
      csv: null,
      choices: new Map(),
    });
    void this.dividends.load(); // so the preview compares with what is saved now
  }

  protected close(): void {
    if (!this.dialog.busy() && !this.reading()) this.dialog.close();
  }

  protected selectPortfolio(id: string): void {
    this.dialog.set('portfolioId', id);
    this.dialog.set('choices', new Map());
    this.dialog.error.set(null);
  }

  protected choose(row: PlannedDividend, include: boolean): void {
    const { choices } = this.dialog.form();
    this.dialog.set('choices', withImportChoice(choices, row.index, include, !row.saved));
    this.dialog.error.set(null);
  }

  protected chooseMany(pick: ImportPick): void {
    const rows = this.plan().map(({ index, saved }) => ({ key: index, saved }));
    this.dialog.set('choices', choicesForPick(pick, rows));
    this.dialog.error.set(null);
  }

  protected async read(file: File | undefined): Promise<void> {
    this.dialog.set('csv', null);
    this.dialog.set('choices', new Map());
    this.dialog.error.set(null);
    this.fileError.set('');
    if (!file) return;
    if (file.size > MAX_BYTES) {
      this.fileError.set('Choose a CSV file smaller than 1 MB.');
      return;
    }
    this.reading.set(true);
    try {
      this.dialog.set('csv', parseDividendCsv(await file.text()));
    } catch (error) {
      this.fileError.set(error instanceof Error ? error.message : 'Could not read the CSV file.');
    } finally {
      this.reading.set(false);
    }
  }

  protected async import(): Promise<void> {
    if (this.dialog.busy() || this.reading()) return;
    const portfolio = this.portfolios.active().find((p) => p.id === this.dialog.form().portfolioId);
    const problem = this.problem(!!portfolio);
    if (!portfolio || problem) {
      this.dialog.error.set(problem);
      return;
    }
    let summary = '';
    await this.dialog.run(
      () => summary,
      async () => {
        const reviewed = JSON.stringify(this.plan());
        await this.dividends.load();
        if (this.dividends.error()) return 'Could not check your saved dividends. Try again.';
        const plan = this.plan();
        if (JSON.stringify(plan) !== reviewed) {
          return 'Your saved dividends have changed. Review the preview, then import again.';
        }
        const rows = toDividendInputs(plan, portfolio.id);
        const left = plan.length - rows.length;
        summary = `Imported ${dividendCount(rows.length)} into ${portfolio.name}.`;
        if (left) summary += ` Left out ${left}.`;
        return this.dividends.importMany(rows);
      },
    );
  }

  private problem(hasPortfolio: boolean): string | null {
    if (!hasPortfolio) return 'Choose a portfolio.';
    if (!this.plan().length) return 'Choose a valid dividends CSV.';
    if (!this.importCount()) return 'Tick at least one dividend to import.';
    return null;
  }

  protected downloadTemplate(): void {
    downloadText('dividends-template.csv', toCsv(DIVIDEND_TEMPLATE, []), 'text/csv;charset=utf-8');
  }

  protected inr(row: PlannedDividend): string {
    return formatMoney(row.amount_inr, 'INR', { digits: 2 });
  }

  protected usd(row: PlannedDividend): string {
    return row.amount_usd === null ? '' : formatMoney(row.amount_usd, 'USD', { digits: 2 });
  }

  protected inrAfterTax(row: PlannedDividend): string {
    return formatMoney(row.amount_inr_after_tax, 'INR', { digits: 2 });
  }

  protected rowSummary(row: PlannedDividend): string {
    return [row.symbol, formatDate(row.paid_on), this.inr(row), this.usd(row)]
      .filter(Boolean)
      .join(' · ');
  }
}

function dividendCount(count: number): string {
  return `${count} ${count === 1 ? 'dividend' : 'dividends'}`;
}
