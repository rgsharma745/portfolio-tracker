import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AutoFocus } from '@openng/optimus-ui/autofocus';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { HoldingsService } from '../../core/data/holdings.service';
import { StockSymbolMapping, StockTradesService } from '../../core/data/stock-trades.service';
import { closeOnBack } from '../../shared/ui/close-on-back';
import { CardTemplate, CellTemplate, Column, DataTable } from '../../shared/ui/data-table';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { SuggestInput } from '../../shared/ui/suggest-input';
import { SymbolMapForm, validateSymbolMapForm } from './symbol-map-form';

/**
 * Trades › Map symbols: trade symbols that stand for another symbol in the holdings. The list,
 * and a form for one mapping that takes the list's place while open (as Categories and budgets).
 */
@Component({
  selector: 'app-symbol-map-dialog',
  imports: [
    AutoFocus,
    ButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DialogModule,
    EditDialog,
    SuggestInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './symbol-map-dialog.html',
  styleUrl: './symbol-map-dialog.scss',
})
export class SymbolMapDialog {
  protected readonly trades = inject(StockTradesService);
  private readonly holdings = inject(HoldingsService);

  protected readonly dialog = new DialogForm<SymbolMapForm>('Mapping');
  private readonly listShown = signal(false);
  protected readonly listOpen = computed(() => this.listShown() && !this.dialog.open());

  protected readonly columns: Column<StockSymbolMapping>[] = [
    { key: 'trade_symbol', header: 'Trade symbol', type: 'text', sortable: false },
    { key: 'holding_symbol', header: 'Holding symbol', type: 'text', sortable: false },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ];

  protected readonly heldSymbols = computed(() =>
    sortedSymbols(this.holdings.stocks().filter(({ market }) => market === 'IN')),
  );
  /** Traded symbols that are not held: the ones that may need a mapping. */
  protected readonly tradeSymbols = computed(() => {
    const held = new Set(this.heldSymbols());
    return sortedSymbols(this.trades.entries()).filter((symbol) => !held.has(symbol));
  });

  constructor() {
    closeOnBack(this.listOpen, () => {
      this.closeList();
      return true;
    });
  }

  showList(): void {
    this.listShown.set(true);
  }

  protected closeList(): void {
    this.listShown.set(false);
  }

  protected add(): void {
    this.dialog.show({ tradeSymbol: '', holdingSymbol: '' });
  }

  protected edit(row: StockSymbolMapping): void {
    this.dialog.show({ tradeSymbol: row.trade_symbol, holdingSymbol: row.holding_symbol }, row.id);
  }

  protected save(): void {
    void this.dialog.submit(
      (form) => validateSymbolMapForm(form, this.trades.mappings(), this.dialog.editingId()),
      (value, id) => this.trades.saveMapping(value, id ?? undefined),
    );
  }

  protected remove(): void {
    const id = this.dialog.editingId();
    if (id) void this.dialog.remove(() => this.trades.removeMapping(id));
  }
}

function sortedSymbols(rows: readonly { symbol: string }[]): string[] {
  return [...new Set(rows.map(({ symbol }) => symbol))].sort((a, b) => a.localeCompare(b));
}
