import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import {
  MF_GROUPS,
  MfAllocationCategory,
  MfAllocationFigures,
  MfAllocationFund,
  MfAllocationItem,
  mfAllocation,
} from '../../core/calc/mf-category';
import { formatMoney, formatShare } from '../../shared/format/money';
import { splitSchemeName } from '../../shared/format/scheme-name';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { AllocationBar } from '../../shared/ui/allocation-bar';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  DetailTemplate,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { EntryDetail, EntryDetails } from '../../shared/ui/entry-details';
import { MoneyPipe, PercentPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';

/** A group, or one of the categories listed under it. */
interface AllocationRow extends MfAllocationFigures {
  id: string;
  label: string;
  /** The group a category belongs to; null on the group's own row. */
  group: string | null;
  items: MfAllocationFund[];
}

/** Mutual funds › Allocation: value by group, then every category with the funds behind it. */
@Component({
  selector: 'app-mf-allocation',
  imports: [
    AllocationBar,
    CardTemplate,
    CellTemplate,
    DataTable,
    DetailTemplate,
    EntryDetails,
    FooterTemplate,
    MoneyPipe,
    PercentPipe,
    PlColorDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mf-allocation.html',
  styleUrl: './mf-allocation.scss',
  host: { class: 'table-fill' },
})
export class MfAllocationView {
  protected readonly bp = inject(BreakpointService);
  readonly items = input.required<readonly MfAllocationItem[]>();

  protected readonly groupOrder = MF_GROUPS.map((group) => group.key);
  protected readonly allocation = computed(() => mfAllocation(this.items()));
  protected readonly unclassified = computed(
    () => this.allocation().groups.find((group) => group.key === 'unclassified')?.funds ?? 0,
  );
  protected readonly rows = computed<AllocationRow[]>(() =>
    this.allocation().groups.flatMap((group) => [
      { ...group, id: group.key, group: null, items: [] },
      ...group.categories.map((category) => ({
        ...category,
        id: rowId(group.key, category),
        group: group.label,
      })),
    ]),
  );
  protected readonly footer = computed(() => ({ ...this.allocation().total }));

  /** Not sortable: sorting would separate the categories from their group. */
  protected readonly columns: Column<AllocationRow>[] = [
    { key: 'label', header: 'Category', type: 'custom' },
    { key: 'funds', header: 'Funds', type: 'custom', alignEnd: true },
    { key: 'value', header: 'Value', type: 'money', sortable: false },
    { key: 'share', header: 'Share', type: 'custom', alignEnd: true },
    { key: 'invested', header: 'Invested', type: 'money', sortable: false },
    { key: 'pl', header: 'P&L', type: 'pl', sortable: false },
    { key: 'plPercent', header: 'P&L %', type: 'percent', sortable: false },
  ];

  protected readonly share = formatShare;
  protected readonly hasFunds = (row: AllocationRow) => row.group !== null;
  /** Index Funds and ETFs appear under several groups, so the group is part of the name. */
  protected readonly detailName = (row: AllocationRow) => `${row.group}: ${row.label}`;

  protected fundCount(count: number): string {
    return `${count} ${count === 1 ? 'fund' : 'funds'}`;
  }

  /** Called from the template, so the amounts follow Hide amounts. */
  protected fundDetails(row: AllocationRow): EntryDetail[] {
    return row.items.map((fund) => ({
      label: splitSchemeName(fund.name).title,
      value: `${formatMoney(fund.value)} · ${formatShare(fund.share)}`,
    }));
  }
}

function rowId(group: string, category: MfAllocationCategory): string {
  return `${group}-${category.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}
