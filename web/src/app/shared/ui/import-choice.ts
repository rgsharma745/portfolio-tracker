import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import type { Column } from './data-table';

/** Last column of an import review; its cells hold `app-import-choice`. */
export const IMPORT_STATUS_COLUMN: Column<unknown> = {
  key: 'status',
  header: 'Status',
  type: 'custom',
  pinEnd: true,
};

export interface ImportOption {
  label: string;
  /** Whether the row is imported. */
  value: boolean;
}

/** For rows that would add a second copy: skipped unless chosen. */
export const IMPORT_AGAIN_OPTIONS: ImportOption[] = [
  { label: 'Skip', value: false },
  { label: 'Import again', value: true },
];

/** For rows that replace what is saved: updated unless skipped. */
export const IMPORT_UPDATE_OPTIONS: ImportOption[] = [
  { label: 'Update', value: true },
  { label: 'Skip', value: false },
];

let nextId = 0;

/** One row's status in an import review: New, or what matched and what to do with it. */
@Component({
  selector: 'app-import-choice',
  imports: [FormsModule, SelectButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (matched()) {
      <span class="status">{{ matchedLabel() }}</span>
      <span [id]="labelId" class="visually-hidden">{{ name() }}</span>
      <p-selectbutton
        class="segment-switch"
        [options]="options()"
        optionLabel="label"
        optionValue="value"
        [ariaLabelledBy]="labelId"
        [ngModel]="included()"
        [ngModelOptions]="{ standalone: true }"
        (ngModelChange)="includedChange.emit($event)"
        [allowEmpty]="false"
        [disabled]="disabled()"
      />
    } @else {
      <span class="status">New</span>
    }
  `,
  styles: `
    :host {
      display: grid;
      justify-items: start;
      gap: 0.25rem;
    }
    .status {
      color: var(--app-text-muted);
      font-size: var(--app-size-support);
    }
  `,
})
export class ImportChoice {
  /** Names the row for screen readers. */
  readonly name = input.required<string>();
  /** The row matches something already saved. */
  readonly matched = input.required<boolean>();
  readonly matchedLabel = input('Already saved');
  readonly options = input<ImportOption[]>(IMPORT_AGAIN_OPTIONS);
  readonly included = input.required<boolean>();
  readonly disabled = input(false);
  readonly includedChange = output<boolean>();

  protected readonly labelId = `import-choice-${nextId++}`;
}
