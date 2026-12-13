import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';

@Component({
  selector: 'app-stock-csv-fields',
  imports: [FormsModule, SelectModule],
  templateUrl: './stock-csv-fields.html',
  styleUrl: './stock-csv-fields.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StockCsvFields {
  readonly prefix = input.required<string>();
  readonly fileLabel = input.required<string>();
  readonly help = input.required<string>();
  readonly options = input.required<{ label: string; value: string }[]>();
  readonly portfolio = input.required<string | null>();
  readonly busy = input(false);
  readonly reading = input(false);
  readonly fileError = input('');
  readonly portfolioChange = output<string>();
  readonly fileChange = output<HTMLInputElement>();
  protected readonly fileName = signal('');

  protected selectFile(input: HTMLInputElement): void {
    this.fileName.set(input.files?.[0]?.name ?? '');
    this.fileChange.emit(input);
  }
}
