import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { matchesSearch, needsFilterSearch, Sort, SortOption } from '../format/sort';
import { closeOnBack } from './close-on-back';
import type { Column } from './data-table';

type Value = string | number | null;
type Draft = Readonly<Record<string, Value>>;
interface Option<T> {
  label: string;
  value: T;
}
type SortColumn = Pick<Column<unknown>, 'key' | 'header' | 'sortable' | 'hiddenHeader' | 'type'>;

/** Keep the typed setter with its option. Only Apply calls it. First choice resets the filter. */
export function listFilter<T extends Value>(
  label: string,
  choices: readonly Option<T>[] | ((draft: Draft) => readonly Option<T>[]),
  value: T,
  select: (value: T) => void,
  preferred?: (draft: Draft) => T,
) {
  return {
    label,
    value,
    preferred,
    options: (draft: Draft) =>
      (typeof choices === 'function' ? choices(draft) : choices).map((option) => ({
        ...option,
        apply: () => select(option.value),
      })),
  };
}
export type ListFilter = ReturnType<typeof listFilter>;

@Component({
  selector: 'app-list-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './list-filters.html',
  styleUrl: './list-filters.scss',
})
export class ListFilters {
  readonly filters = input<ListFilter[]>([]);
  readonly columns = input<readonly SortColumn[]>([]);
  readonly sortOptions = input<SortOption[]>([]);
  readonly sort = model<Sort>({ key: 'date', order: -1 });
  readonly defaultOrder = input<1 | -1>(-1);
  readonly defaultKey = input('date');
  readonly defaultLabel = input('');
  protected readonly fields = computed(() => {
    const fields = this.sortOptions().length
      ? this.sortOptions()
      : this.columns()
          .filter((c) => !c.hiddenHeader && (c.sortable ?? c.type !== 'custom'))
          .map((c) => ({ value: c.key, label: c.header }));
    return this.defaultLabel() ? [{ value: '', label: this.defaultLabel() }, ...fields] : fields;
  });
  protected readonly current = computed(() =>
    this.fields().find((f) => f.value === this.sort().key),
  );
  protected readonly active = computed(() => {
    const values = this.saved();
    return this.filters().filter((f) => f.value !== f.options(values)[0]?.value).length;
  });
  private readonly sheet = viewChild.required<ElementRef<HTMLDialogElement>>('sheet');
  protected readonly sheetOpen = signal(false);
  protected readonly group = signal('');
  protected readonly query = signal('');
  protected readonly draft = signal<Draft>({});
  protected readonly pending = signal<Sort>({ key: '', order: 1 });
  protected readonly defaultSort = computed<Sort>(() => ({
    key: this.defaultKey(),
    order: this.defaultKey() ? this.defaultOrder() : 1,
  }));
  protected readonly sortChip = computed(() => {
    const { key, order } = this.pending();
    const initial = this.defaultSort();
    if (key === initial.key && order === initial.order) return null;
    return this.fields().find((f) => f.value === key)?.label ?? null;
  });
  protected readonly filterChips = computed(() => {
    const values = this.draft();
    return this.filters().flatMap((f) => {
      const [reset, ...choices] = f.options(values);
      const choice = choices.find((o) => o.value === values[f.label]);
      return choice ? [{ group: f.label, label: choice.label, reset: reset.value }] : [];
    });
  });
  protected readonly options = computed(
    () =>
      this.filters()
        .find((f) => f.label === this.group())
        ?.options(this.draft()) ?? [],
  );
  protected readonly searchable = computed(() => needsFilterSearch(this.options()));
  protected readonly visible = computed(() =>
    this.options().filter((o) => matchesSearch(this.query(), o.label)),
  );

  constructor() {
    closeOnBack(this.sheetOpen, () => {
      this.sheet().nativeElement.close();
      return true;
    });
  }

  protected dismissBackdrop(event: PointerEvent, dialog: HTMLDialogElement): void {
    if (event.target === dialog) dialog.close();
  }
  private saved(): Draft {
    return Object.fromEntries(this.filters().map((f) => [f.label, f.value]));
  }
  protected open(dialog: HTMLDialogElement, event: Event, sort = false): void {
    if (event.currentTarget instanceof HTMLElement)
      event.currentTarget.focus({ preventScroll: true });
    this.draft.set(this.saved());
    this.pending.set(this.sort());
    this.chooseGroup(sort ? '' : (this.filters()[0]?.label ?? ''));
    dialog.showModal();
    this.sheetOpen.set(true);
  }
  protected chooseGroup(label: string): void {
    this.group.set(label);
    this.query.set('');
  }
  protected chooseSort(key: string): void {
    if (key !== this.pending().key)
      this.pending.set({
        key,
        order: ['', 'company', 'name', 'symbol', 'account', 'market', 'label'].includes(key)
          ? 1
          : -1,
      });
  }
  protected choose(value: Value, group = this.group()): void {
    this.draft.set(this.normalize({ ...this.draft(), [group]: value }));
    if (group !== this.group() || this.draft()[group] === this.options()[0]?.value)
      this.query.set('');
  }
  // Parent choices precede dependent choices, e.g. Market before Stock.
  private normalize(values: Record<string, Value>): Draft {
    for (const f of this.filters()) {
      const options = f.options(values);
      if (!options.some((o) => o.value === values[f.label])) {
        const preferred = f.label in values ? f.preferred?.(values) : undefined;
        values[f.label] =
          options.find((o) => o.value === preferred)?.value ?? options[0]?.value ?? null;
      }
    }
    return values;
  }
  protected clear(dialog: HTMLDialogElement): void {
    this.draft.set(this.normalize({}));
    this.pending.set(this.defaultSort());
    this.query.set('');
    this.apply(dialog);
  }
  protected apply(dialog: HTMLDialogElement): void {
    const values = this.draft();
    const filters = this.filters();
    dialog.close();
    for (const f of filters) {
      if (values[f.label] !== f.value)
        f.options(values)
          .find((o) => o.value === values[f.label])
          ?.apply();
    }
    if (this.fields().length) this.sort.set(this.pending());
  }
}
