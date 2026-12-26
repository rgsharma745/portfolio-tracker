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
/** Ticked choices of the multi-select filters; none means no filter. */
type Picks = Readonly<Record<string, readonly Value[]>>;
interface Option<T> {
  label: string;
  value: T;
}
type SortColumn = Pick<Column<unknown>, 'key' | 'header' | 'sortable' | 'hiddenHeader' | 'type'>;

interface MultiSelect {
  picked: readonly Value[];
  apply: (picked: readonly Value[]) => void;
}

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
    multi: undefined as MultiSelect | undefined,
    options: (draft: Draft) =>
      (typeof choices === 'function' ? choices(draft) : choices).map((option) => ({
        ...option,
        apply: () => select(option.value),
      })),
  };
}
export type ListFilter = ReturnType<typeof listFilter>;

/**
 * A filter with tick boxes. The first choice stands for no filter: it is ticked while nothing
 * else is. `select` gets the ticked values in the order of the choices, or none for all of them.
 */
export function multiFilter<T extends Value>(
  label: string,
  choices: readonly Option<T>[],
  picked: readonly T[],
  select: (values: T[]) => void,
): ListFilter {
  const [reset, ...rest] = choices;
  return {
    // The single value only tells whether the filter is on; the choices are in `multi`.
    ...listFilter<Value>(label, choices, picked[0] ?? reset.value, () => undefined),
    multi: {
      picked,
      apply: (values) => {
        const chosen = rest.map((o) => o.value).filter((value) => values.includes(value));
        select(chosen.length === rest.length ? [] : chosen);
      },
    },
  };
}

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
  protected readonly picks = signal<Picks>({});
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
      if (f.multi) {
        const picked = this.picks()[f.label] ?? [];
        return choices
          .filter((o) => picked.includes(o.value))
          .map((o) => ({ group: f.label, label: o.label, reset: o.value }));
      }
      const choice = choices.find((o) => o.value === values[f.label]);
      return choice ? [{ group: f.label, label: choice.label, reset: reset.value }] : [];
    });
  });
  private readonly filter = computed(() => this.filters().find((f) => f.label === this.group()));
  protected readonly multi = computed(() => !!this.filter()?.multi);
  protected readonly options = computed(() => this.filter()?.options(this.draft()) ?? []);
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
    this.picks.set(Object.fromEntries(this.filters().map((f) => [f.label, f.multi?.picked ?? []])));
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
  protected isPicked(value: Value): boolean {
    const picked = this.picks()[this.group()] ?? [];
    return picked.length ? picked.includes(value) : value === this.options()[0]?.value;
  }
  /** Ticks or unticks a choice; the first one unticks the rest. */
  protected toggle(value: Value, group = this.group()): void {
    const filter = this.filters().find((f) => f.label === group);
    const picked = this.picks()[group] ?? [];
    let next: readonly Value[] = [...picked, value];
    if (value === filter?.options(this.draft())[0]?.value) next = [];
    else if (picked.includes(value)) next = picked.filter((v) => v !== value);
    this.picks.set({ ...this.picks(), [group]: next });
  }
  protected toggleBox(value: Value, box: HTMLInputElement): void {
    this.toggle(value);
    // Unticking "All" changes nothing, so the binding would not tick the box again.
    box.checked = this.isPicked(value);
  }
  protected removeChip(chip: { group: string; reset: Value }): void {
    if (this.filters().find((f) => f.label === chip.group)?.multi)
      this.toggle(chip.reset, chip.group);
    else this.choose(chip.reset, chip.group);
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
    this.picks.set({});
    this.pending.set(this.defaultSort());
    this.query.set('');
    this.apply(dialog);
  }
  protected apply(dialog: HTMLDialogElement): void {
    const values = this.draft();
    const picks = this.picks();
    const filters = this.filters();
    dialog.close();
    for (const f of filters) {
      if (f.multi) f.multi.apply(picks[f.label] ?? []);
      else if (values[f.label] !== f.value)
        f.options(values)
          .find((o) => o.value === values[f.label])
          ?.apply();
    }
    if (this.fields().length) this.sort.set(this.pending());
  }
}
