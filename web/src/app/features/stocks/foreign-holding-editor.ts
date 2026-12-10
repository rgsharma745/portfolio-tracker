import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectButtonModule } from 'primeng/selectbutton';
import { localIsoDate } from '../../core/calc/common';
import {
  ForeignEquityService,
  ForeignHoldingAdjustment,
} from '../../core/data/foreign-equity.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate } from '../../shared/format/number';
import { onlyErrors } from '../../shared/format/validation';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { StockRow } from './stock-rows';

interface AdjustmentForm {
  kind: 'split' | 'override';
  date: string;
  first: string;
  second: string;
}

@Component({
  selector: 'app-foreign-holding-editor',
  imports: [ButtonModule, DateInput, EditDialog, FormsModule, InputTextModule, SelectButtonModule],
  templateUrl: './foreign-holding-editor.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForeignHoldingEditor {
  private readonly service = inject(ForeignEquityService);
  protected readonly dialog = new DialogForm<AdjustmentForm>();
  protected readonly holding = signal<StockRow | null>(null);
  protected readonly history = signal<ForeignHoldingAdjustment[]>([]);
  protected readonly loading = signal(false);
  protected readonly historyError = signal(false);
  protected readonly today = localIsoDate();
  protected readonly kinds: { label: string; value: AdjustmentForm['kind'] }[] = [
    { label: 'Stock split', value: 'split' },
    { label: 'Manual override', value: 'override' },
  ];

  show(row: StockRow): void {
    this.holding.set(row);
    this.newAdjustment();
    void this.loadHistory();
  }

  protected async loadHistory(): Promise<void> {
    const row = this.holding();
    if (!row) return;
    this.history.set([]);
    this.loading.set(true);
    this.historyError.set(false);
    const entries = await this.service.holdingAdjustments(row.holding.portfolio_id, row.symbol);
    if (this.holding() !== row) return;
    this.loading.set(false);
    this.historyError.set(entries === null);
    this.history.set(entries ?? []);
  }

  protected newAdjustment(): void {
    this.dialog.show({ kind: 'split', date: this.today, first: '', second: '' });
  }

  protected editAdjustment(entry: ForeignHoldingAdjustment): void {
    const split = entry.kind === 'split';
    this.dialog.show(
      {
        kind: split ? 'split' : 'override',
        date: entry.effective_on,
        first: split ? String(entry.shares_before) : (entry.quantity ?? ''),
        second: split ? String(entry.shares_after) : (entry.invested ?? ''),
      },
      entry.id,
    );
  }

  protected changeKind(kind: AdjustmentForm['kind']): void {
    this.dialog.form.update((form) => ({ ...form, kind, first: '', second: '' }));
    this.dialog.errors.set({});
  }

  protected save(): void {
    const row = this.holding();
    if (!row || this.dialog.busy()) return;
    void this.dialog.submit(
      (form) => {
        const split = form.kind === 'split';
        const first = form.first.trim();
        const second = form.second.trim();
        const whole = (value: string) =>
          /^\d{1,10}$/.test(value) && Number(value) > 0 && Number(value) <= 2147483647;
        const decimal = (value: string) => /^\d{1,18}(?:\.\d+)?$/.test(value);
        const errors = onlyErrors<AdjustmentForm>({
          date:
            /^\d{4}-\d{2}-\d{2}$/.test(form.date) && form.date <= this.today
              ? undefined
              : 'Choose a date on or before today.',
          first: (split ? whole(first) : decimal(first) && /[1-9]/.test(first))
            ? undefined
            : split
              ? 'Enter a positive whole number.'
              : 'Enter a positive share count.',
          second: (split ? whole(second) : decimal(second))
            ? split && Number(first) === Number(second)
              ? 'Enter a different share count.'
              : undefined
            : split
              ? 'Enter a positive whole number.'
              : 'Enter a non-negative USD amount.',
        });
        const value = Object.keys(errors).length
          ? null
          : {
              effective_on: form.date,
              kind: form.kind,
              ...(split
                ? { shares_before: first, shares_after: second }
                : { quantity: first, invested: second }),
            };
        return { errors, value };
      },
      (value, id) =>
        this.service.writeHoldingAdjustment(row.holding.portfolio_id, row.symbol, value, id),
    );
  }

  protected remove(): void {
    const row = this.holding();
    const id = this.dialog.editingId();
    if (!row || !id) return;
    void this.dialog.run(() =>
      this.service.writeHoldingAdjustment(row.holding.portfolio_id, row.symbol, null, id),
    );
  }

  protected describe(entry: ForeignHoldingAdjustment): string {
    const details =
      entry.kind === 'split'
        ? `Stock split · ${entry.shares_after} for ${entry.shares_before}`
        : `Manual override · ${entry.quantity} shares · ${formatMoney(Number(entry.invested), 'USD')}`;
    return `${formatDate(entry.effective_on)} · ${details}`;
  }
}
