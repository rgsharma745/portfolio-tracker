import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import type { Column } from './data-table';
import type { QuickSelectOption } from './quick-select';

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

export type ImportPick = 'all' | 'new' | 'matched' | 'none';

/**
 * Quick selections for a review. `matched` has one value per row: whether it matches something
 * saved, or null when not known yet. A group is offered only when it is part of the file.
 */
export function importPicks(
  matched: readonly (boolean | null)[],
  matchedLabel = 'Saved',
): QuickSelectOption<ImportPick>[] {
  const options: QuickSelectOption<ImportPick>[] = [{ value: 'all', label: 'Select all' }];
  const group = (value: ImportPick, label: string, count: number) => {
    if (count && count < matched.length) options.push({ value, label: `${label} (${count})` });
  };
  group('new', 'New', matched.filter((row) => row === false).length);
  group('matched', matchedLabel, matched.filter(Boolean).length);
  return [...options, { value: 'none', label: 'Clear all' }];
}

/** Whether a quick selection ticks a row. */
export function isPicked(pick: ImportPick, matched: boolean | null): boolean {
  if (pick === 'new') return matched === false;
  if (pick === 'matched') return matched === true;
  return pick === 'all';
}

/** The choices a quick selection makes, for rows whose default tick is "not saved". */
export function choicesForPick(
  pick: ImportPick,
  rows: readonly { key: number; saved: boolean | null }[],
): ImportChoices<number> {
  const choices = new Map<number, boolean>();
  for (const { key, saved } of rows) {
    const include = isPicked(pick, saved);
    if (include !== !saved) choices.set(key, include);
  }
  return choices;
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
