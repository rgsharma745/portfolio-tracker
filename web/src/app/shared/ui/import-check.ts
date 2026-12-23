import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import type { Column } from './data-table';

/** First column of an import review; its cells hold `app-import-check`. */
export const IMPORT_CHECK_COLUMN: Column<unknown> = {
  key: 'include',
  header: 'Import',
  type: 'custom',
  hiddenHeader: true,
  cellClass: 'w-px',
};

/** Last column of an import review: New, or what the row matches. */
export const IMPORT_STATUS_COLUMN: Column<unknown> = {
  key: 'status',
  header: 'Status',
  type: 'custom',
};

/** Choices that differ from a row's default tick, by row key. */
export type ImportChoices<K> = ReadonlyMap<K, boolean>;

/** Records a tick. Going back to the default forgets the choice. */
export function withImportChoice<K>(
  choices: ImportChoices<K>,
  key: K,
  include: boolean,
  byDefault: boolean,
): ImportChoices<K> {
  const next = new Map(choices);
  if (include === byDefault) next.delete(key);
  else next.set(key, include);
  return next;
}

let nextId = 0;

/** The tick box of one row in an import review: ticked rows are imported. */
@Component({
  selector: 'app-import-check',
  imports: [FormsModule, CheckboxModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label [for]="inputId">
      <p-checkbox
        [inputId]="inputId"
        [binary]="true"
        [ngModel]="included()"
        [ngModelOptions]="{ standalone: true }"
        (ngModelChange)="includedChange.emit($event)"
        [disabled]="disabled()"
      />
      <span class="visually-hidden">Import {{ name() }}</span>
    </label>
  `,
  styles: `
    /* The whole label is the touch target; negative margins keep rows at their usual height. */
    label {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      inline-size: 2.75rem;
      block-size: 2.75rem;
      margin: -0.75rem;
      vertical-align: middle;
      cursor: pointer;
    }
  `,
})
export class ImportCheck {
  /** Names the row for screen readers. */
  readonly name = input.required<string>();
  readonly included = input.required<boolean>();
  readonly disabled = input(false);
  readonly includedChange = output<boolean>();

  protected readonly inputId = `import-check-${nextId++}`;
}
