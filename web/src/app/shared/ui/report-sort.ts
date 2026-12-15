import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectModule } from '@openng/optimus-ui/select';
import { Sort, sortChoices } from '../format/sort';
import type { Column } from './data-table';

type SortColumn = Pick<Column<unknown>, 'key' | 'header' | 'sortable' | 'hiddenHeader'>;

/** The same sort state drives desktop column headers and the phone picker. */
@Component({
  selector: 'app-report-sort',
  imports: [FormsModule, SelectModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label for="report-sort">Sort by</label>
    <p-select
      inputId="report-sort"
      ariaLabel="Sort by"
      [options]="choices()"
      optionLabel="label"
      optionValue="id"
      [ngModel]="sort().key + ':' + sort().order"
      (ngModelChange)="choose($event)"
      appendTo="body"
      [fluid]="true"
    />
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1 1 calc(100% - 48px);
      min-inline-size: 0;
      max-inline-size: 21rem;
      font-size: 0.8125rem;
      font-weight: 500;
      white-space: nowrap;
    }
    p-select {
      min-inline-size: 0;
      flex: 1;
    }
  `,
})
export class ReportSort {
  readonly columns = input.required<readonly SortColumn[]>();
  readonly sort = input.required<Sort>();
  readonly sortChange = output<Sort>();
  readonly defaultLabel = input('');
  protected readonly choices = computed(() => {
    const choices = sortChoices(
      this.columns()
        .filter((c) => !c.hiddenHeader && c.sortable !== false)
        .map((c) => ({ value: c.key, label: c.header })),
    );
    return this.defaultLabel()
      ? [{ id: ':1', label: this.defaultLabel(), sort: { key: '', order: 1 } as const }, ...choices]
      : choices;
  });
  protected choose(id: string): void {
    const choice = this.choices().find((option) => option.id === id);
    if (choice) this.sortChange.emit(choice.sort);
  }
}
