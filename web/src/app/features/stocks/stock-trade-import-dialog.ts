import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { MessageModule } from '@openng/optimus-ui/message';
import { localIsoDate } from '../../core/calc/common';
import { PortfolioService } from '../../core/data/portfolio.service';
import { StockTradesService } from '../../core/data/stock-trades.service';
import { toCsv } from '../../shared/format/csv';
import { downloadText } from '../../shared/format/download';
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
import { QuickSelect } from '../../shared/ui/quick-select';
import {
  PlannedTrade,
  StockTradeCsv,
  TRADE_TEMPLATE,
  fillsIds,
  parseStockTradeCsv,
  planTradeImport,
  toTradeInputs,
} from './stock-trade-import';
import { sideLabel, tradePrice } from './stock-trade-rows';

const MAX_BYTES = 1024 * 1024;

interface ImportForm {
  portfolioId: string | null;
  csv: StockTradeCsv | null;
  /** Ticks changed by hand, by position in the file. */
  choices: ImportChoices<number>;
}

/** Trades › Import trades CSV: choose a portfolio and file, review the rows, import. */
@Component({
  selector: 'app-stock-trade-import-dialog',
  imports: [
    ButtonModule,
    MessageModule,
    CardTemplate,
    CellTemplate,
    CsvImportFields,
    DataTable,
    EditDialog,
    ImportCheck,
    QuickSelect,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './stock-trade-import-dialog.html',
  styleUrl: './stock-trade-import-dialog.scss',
})
export class StockTradeImportDialog {
  private readonly trades = inject(StockTradesService);
  private readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);

  protected readonly dialog = new DialogForm<ImportForm>('Trades import');
  protected readonly reading = signal(false);
  protected readonly fileError = signal('');

  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );
  protected readonly plan = computed(() => {
    const { portfolioId, csv, choices } = this.dialog.form();
    return planTradeImport(csv?.rows ?? [], this.trades.entries(), portfolioId, choices);
  });
  protected readonly importCount = computed(() => this.plan().filter((row) => row.included).length);
  /** Saved trades that get the IDs in the file. */
  protected readonly fillCount = computed(() => this.plan().filter(fillsIds).length);
  protected readonly saveLabel = computed(() => {
    const count = this.importCount();
    if (count) return `Import ${tradeCount(count)}`;
    const fills = this.fillCount();
    return fills ? `Add IDs to ${tradeCount(fills)}` : 'Import trades';
  });
  protected readonly status = computed(() => {
    if (this.reading()) return 'Reading CSV…';
    if (!this.plan().length) return '';
    const left = this.plan().length - this.importCount();
    const ready = `${tradeCount(this.importCount())} ready to import.`;
    return [
      ready,
      left ? `${left} not ticked.` : '',
      this.fillCount()
        ? `Order and trade IDs will be added to ${savedCount(this.fillCount())}.`
        : '',
    ]
      .filter(Boolean)
      .join(' ');
  });
  /** Says how many rows are for another segment, or '' for none. */
  protected readonly otherSegmentsNote = computed(() => {
    const count = this.dialog.form().csv?.otherSegments ?? 0;
    if (!count) return '';
    return count === 1
      ? '1 row is left out because its segment is not EQ.'
      : `${count} rows are left out because their segment is not EQ.`;
  });

  protected readonly picks = computed(() => importPicks(this.plan().map((row) => row.saved)));
  /** Status needs a portfolio to compare with. */
  protected readonly columns = computed<Column<PlannedTrade>[]>(() => [
    IMPORT_CHECK_COLUMN,
    { key: 'symbol', header: 'Symbol', type: 'custom' },
    { key: 'entry_date', header: 'Date', type: 'custom' },
    { key: 'side', header: 'Side', type: 'custom' },
    { key: 'quantity', header: 'Quantity', type: 'units', sortable: false },
    { key: 'price', header: 'Price', type: 'custom', alignEnd: true },
    ...(this.dialog.form().portfolioId ? [IMPORT_STATUS_COLUMN] : []),
  ]);
  protected readonly formatDate = formatDate;
  protected readonly formatUnits = formatUnits;
  protected readonly sideLabel = sideLabel;
  protected readonly price = tradePrice;

  show(): void {
    const active = this.portfolios.active();
    const only = active.length === 1 ? active[0].id : null;
    this.fileError.set('');
    this.dialog.show({
      portfolioId: this.portfolios.scope() ?? only,
      csv: null,
      choices: new Map(),
    });
    void this.trades.load(); // so the preview compares with what is saved now
  }

  protected close(): void {
    if (!this.dialog.busy() && !this.reading()) this.dialog.close();
  }

  protected selectPortfolio(id: string): void {
    this.dialog.set('portfolioId', id);
    this.dialog.set('choices', new Map());
    this.dialog.error.set(null);
  }

  protected choose(row: PlannedTrade, include: boolean): void {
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
      this.dialog.set('csv', parseStockTradeCsv(await file.text(), localIsoDate()));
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
        await this.trades.load();
        if (this.trades.error()) return 'Could not check your saved trades. Try again.';
        const plan = this.plan();
        if (JSON.stringify(plan) !== reviewed) {
          return 'Your saved trades have changed. Review the preview, then import again.';
        }
        summary = this.summary(portfolio.name);
        return this.trades.importMany(toTradeInputs(plan, portfolio.id));
      },
    );
  }

  private summary(portfolio: string): string {
    const count = this.importCount();
    const fills = this.fillCount();
    const left = this.plan().length - count - fills;
    return [
      count ? `Imported ${tradeCount(count)} into ${portfolio}.` : '',
      fills ? `Added IDs to ${savedCount(fills)}.` : '',
      left ? `Left out ${left}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  private problem(hasPortfolio: boolean): string | null {
    if (!hasPortfolio) return 'Choose a portfolio.';
    if (!this.plan().length) return 'Choose a valid trades CSV.';
    if (!this.importCount() && !this.fillCount()) return 'Tick at least one trade to import.';
    return null;
  }

  protected downloadTemplate(): void {
    downloadText('trades-template.csv', toCsv(TRADE_TEMPLATE, []), 'text/csv;charset=utf-8');
  }

  protected rowSummary(row: PlannedTrade): string {
    return [
      row.symbol,
      formatDate(row.entry_date),
      sideLabel(row.side),
      `${formatUnits(row.quantity)} at ${tradePrice(row.price)}`,
    ].join(' · ');
  }
}

function savedCount(count: number): string {
  return `${count} saved ${count === 1 ? 'trade' : 'trades'}`;
}

function tradeCount(count: number): string {
  return `${count} ${count === 1 ? 'trade' : 'trades'}`;
}
