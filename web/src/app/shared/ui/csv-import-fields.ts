import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { FileUploadModule } from '@openng/optimus-ui/fileupload';
import type { FileSelectEvent } from '@openng/optimus-ui/types/fileupload';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';

@Component({
  selector: 'app-csv-import-fields',
  host: { '(dragover)': '$event.preventDefault()', '(drop)': '$event.preventDefault()' },
  imports: [FormsModule, ButtonModule, FileUploadModule, SelectModule],
  templateUrl: './csv-import-fields.html',
  styleUrl: './csv-import-fields.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CsvImportFields {
  readonly prefix = input.required<string>();
  readonly fileLabel = input.required<string>();
  readonly help = input.required<string>();
  readonly options = input.required<{ label: string; value: string }[]>();
  readonly portfolio = input.required<string | null>();
  readonly busy = input(false);
  readonly reading = input(false);
  readonly fileError = input('');
  /**
   * Where the rows came from when not a file (Sync from Kite). Hides the file picker and locks the
   * portfolio, which the rows were fetched for.
   */
  readonly source = input<string | null>(null);
  readonly portfolioChange = output<string>();
  readonly fileChange = output<File | undefined>();
  protected readonly fileName = signal('');

  protected selectFile(event: FileSelectEvent): void {
    if (this.busy() || this.reading()) return;
    const file = event.files[0];
    this.fileName.set(file?.name ?? '');
    this.fileChange.emit(file);
  }
}
