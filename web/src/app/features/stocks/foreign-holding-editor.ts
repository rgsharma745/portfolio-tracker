import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { localIsoDate } from '../../core/calc/common';
import {
  ForeignEquityService,
  ForeignHoldingOverride,
} from '../../core/data/foreign-equity.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate } from '../../shared/format/number';
import { onlyErrors } from '../../shared/format/validation';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { StockRow } from './stock-rows';

interface OverrideForm {
  date: string;
  quantity: string;
  invested: string;
}

@Component({
  selector: 'app-foreign-holding-editor',
  imports: [ButtonModule, DateInput, EditDialog, FormsModule, InputTextModule],
  templateUrl: './foreign-holding-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForeignHoldingEditor {
  private readonly service = inject(ForeignEquityService);
  protected readonly dialog = new DialogForm<OverrideForm>();
  protected readonly holding = signal<StockRow | null>(null);
  protected readonly history = signal<ForeignHoldingOverride[]>([]);
  protected readonly loading = signal(false);
  protected readonly historyError = signal(false);
  protected readonly today = localIsoDate();

  show(row: StockRow): void {
    this.holding.set(row);
    this.newOverride();
    void this.loadHistory();
  }

  protected async loadHistory(): Promise<void> {
    const row = this.holding();
    if (!row) return;
    this.history.set([]);
    this.loading.set(true);
    this.historyError.set(false);
    const entries = await this.service.holdingOverrides(row.holding.portfolio_id, row.symbol);
    if (this.holding() !== row) return;
    this.loading.set(false);
    this.historyError.set(entries === null);
    this.history.set(entries ?? []);
  }

  protected newOverride(): void {
    this.dialog.show({ date: this.today, quantity: '', invested: '' });
  }

  protected editOverride(entry: ForeignHoldingOverride): void {
    this.dialog.show(
      { date: entry.effective_on, quantity: entry.quantity ?? '', invested: entry.invested ?? '' },
      entry.id,
    );
  }

  protected save(): void {
    const row = this.holding();
    if (!row || this.dialog.busy()) return;
    void this.dialog.submit(
      (form) => {
        const quantity = form.quantity.trim();
        const invested = form.invested.trim();
        const decimal = (value: string) => /^\d{1,18}(?:\.\d+)?$/.test(value);
        const errors = onlyErrors<OverrideForm>({
          date:
            /^\d{4}-\d{2}-\d{2}$/.test(form.date) && form.date <= this.today
              ? undefined
              : 'Choose a date on or before today.',
          quantity:
            decimal(quantity) && /[1-9]/.test(quantity)
              ? undefined
              : 'Enter a positive share count.',
          invested: decimal(invested) ? undefined : 'Enter a non-negative USD amount.',
        });
        const value = Object.keys(errors).length
          ? null
          : { effective_on: form.date, kind: 'override', quantity, invested };
        return { errors, value };
      },
      (value, id) =>
        this.service.writeHoldingOverride(row.holding.portfolio_id, row.symbol, value, id),
    );
  }

  protected remove(): void {
    const row = this.holding();
    const id = this.dialog.editingId();
    if (!row || !id) return;
    void this.dialog.run(() =>
      this.service.writeHoldingOverride(row.holding.portfolio_id, row.symbol, null, id),
    );
  }

  protected describe(entry: ForeignHoldingOverride): string {
    return `${formatDate(entry.effective_on)} · ${entry.quantity} shares · ${formatMoney(Number(entry.invested), 'USD')}`;
  }
}
