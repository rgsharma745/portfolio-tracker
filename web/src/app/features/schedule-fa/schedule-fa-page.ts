import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { TagModule } from '@openng/optimus-ui/tag';
import { localIsoDate } from '../../core/calc/common';
import {
  FaDetails,
  FaEntity,
  FaField,
  FaIssue,
  FaRow,
  acceptDefaults,
  defaultFaYear,
  faYears,
  scheduleFa,
  usesDefaults,
} from '../../core/calc/schedule-fa';
import { DividendsService } from '../../core/data/dividends.service';
import { EquityService } from '../../core/data/equity.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { JobTriggerService } from '../../core/data/job-trigger.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { RefreshService } from '../../core/data/refresh.service';
import { retryAdvice } from '../../core/data/connection';
import { ScheduleFaService } from '../../core/data/schedule-fa.service';
import { downloadText } from '../../shared/format/download';
import { formatDate } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { ActionMenu } from '../../shared/ui/action-menu';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListFilters, multiFilter } from '../../shared/ui/list-filters';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { StatCard } from '../../shared/ui/stat-card';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { faCsv, faFilename, faInput } from './schedule-fa-input';

const JOB = 'fetch_fa_data';
const AMOUNTS = ['initial', 'peak', 'closing', 'credited', 'proceeds'] as const;
type Amount = (typeof AMOUNTS)[number];

const DETAIL_FIELDS: readonly { key: FaField; label: string }[] = [
  { key: 'name', label: 'Name of entity' },
  { key: 'country_name', label: 'Country' },
  { key: 'country_code', label: 'Country code' },
  { key: 'address', label: 'Address' },
  { key: 'zip_code', label: 'ZIP code' },
  { key: 'entity_nature', label: 'Nature of entity' },
];
type Scheme = FaRow['scheme'];
const SCHEMES: readonly { label: string; value: Scheme }[] = [
  { label: 'Stocks', value: 'Stock' },
  { label: 'RSU', value: 'RSU' },
  { label: 'ESOP', value: 'ESOP' },
  { label: 'ESPP', value: 'ESPP' },
];
type DetailsForm = Record<FaField, string>;

/** The day of the sale or, for a lot sold in parts, how many days and the latest. */
function saleDateText(dates: readonly string[]): string {
  const latest = dates.at(-1);
  if (!latest) return '';
  return dates.length === 1
    ? formatDate(latest)
    : `${dates.length} dates, last ${formatDate(latest)}`;
}

interface HoldingRow extends FaRow {
  id: string;
  name: string;
  /** When it was sold in the year; empty if it was not. */
  sold: string;
  /** A cell of its CSV row is empty; not counting closing balances the year has not reached. */
  incomplete: boolean;
}

/** Schedule FA of the income tax return, table A3, for one portfolio and calendar year. */
@Component({
  selector: 'app-schedule-fa-page',
  imports: [
    ActionMenu,
    ButtonModule,
    CardTemplate,
    CellTemplate,
    DataTable,
    DatePipe,
    EditDialog,
    EmptyState,
    ErrorState,
    FooterTemplate,
    FormsModule,
    InputTextModule,
    ListFilters,
    ListSkeleton,
    MessageModule,
    MoneyPipe,
    RouterLink,
    StatCard,
    TabsModule,
    TagModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './schedule-fa-page.html',
  styleUrl: './schedule-fa-page.scss',
})
export class ScheduleFaPage implements OnInit {
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly trigger = inject(JobTriggerService);
  private readonly service = inject(ScheduleFaService);
  private readonly equity = inject(EquityService);
  private readonly dividends = inject(DividendsService);
  private readonly holdings = inject(HoldingsService);
  private readonly refresher = inject(RefreshService);
  private readonly notifications = inject(SuccessNotifications);
  private readonly today = localIsoDate();

  protected readonly job = JOB;
  protected readonly formatDate = formatDate;

  private readonly sources = [this.service, this.equity, this.dividends, this.holdings];
  protected readonly loaded = computed(
    () => this.portfolios.loaded() && this.sources.every((source) => source.loaded()),
  );
  protected readonly failed = computed(() => this.sources.some((source) => source.error()));

  /** A return belongs to one person, so "All" needs a choice unless there is only one. */
  protected readonly portfolio = computed(() => {
    const active = this.portfolios.active();
    const id = this.portfolios.scope() ?? (active.length === 1 ? active[0].id : null);
    return active.find((p) => p.id === id) ?? null;
  });

  private readonly input = computed(() => {
    const portfolio = this.portfolio();
    if (!portfolio) return null;
    return faInput({
      portfolio: portfolio.id,
      ledger: this.service.ledger(),
      equity: this.equity.ledger(),
      dividends: this.dividends.entries(),
      legacy: this.holdings.legacyUs(),
    });
  });
  /** Years since the first purchase, the running one first; empty when nothing was held. */
  protected readonly years = computed(() => {
    const input = this.input();
    if (!input) return [];
    const dates = [
      ...input.trades.map((trade) => trade.entry_date),
      ...input.awards.map((award) => award.acquiredOn),
    ].sort((a, b) => a.localeCompare(b));
    if (!dates.length && !input.undated.length) return [];
    return faYears(dates[0] ?? null, this.today);
  });
  private readonly chosenYear = signal<number | null>(null);
  protected readonly year = computed(() => {
    const years = this.years();
    const chosen = this.chosenYear();
    return chosen !== null && years.includes(chosen) ? chosen : defaultFaYear(years, this.today);
  });

  private readonly report = computed(() => {
    const input = this.input();
    const year = this.year();
    const prices = this.service.prices();
    if (!input || year === null || prices?.year !== year) return null;
    return scheduleFa({ ...input, year, today: this.today, prices: prices.rows });
  });
  protected readonly ready = computed(() => this.report() !== null);
  protected readonly running = computed(() => this.report()?.running ?? false);
  protected readonly pricesTo = computed(() => this.report()?.pricesTo ?? null);
  protected readonly issues = computed(() => this.report()?.issues ?? []);
  /** Every holding of the year. The file always has them all, whatever the filter shows. */
  protected readonly rows = computed<HoldingRow[]>(() =>
    (this.report()?.rows ?? []).map((row) => ({
      ...row,
      id: row.key,
      name: row.entity.details.name ?? '',
      sold: saleDateText(row.soldOn),
      incomplete:
        AMOUNTS.some((key) => row[key] === null && !(key === 'closing' && this.running())) ||
        !row.entity.details.name ||
        !row.entity.details.entity_nature,
    })),
  );
  protected readonly sort = signal<Sort>({ key: 'symbol', order: 1 });
  /** Types this portfolio has in any year, so a choice survives stepping through the years. */
  private readonly schemes = computed(() => {
    const input = this.input();
    const held = new Set<Scheme>(input?.awards.map((award) => award.scheme));
    if (input?.trades.length) held.add('Stock');
    return SCHEMES.filter((scheme) => held.has(scheme.value));
  });
  private readonly chosenSchemes = signal<readonly Scheme[]>([]);
  /** The chosen types this portfolio has; none means all of them. */
  private readonly picked = computed(() =>
    this.schemes()
      .map((scheme) => scheme.value)
      .filter((scheme) => this.chosenSchemes().includes(scheme)),
  );
  protected readonly allTypes = computed(() => !this.picked().length);
  protected readonly filters = computed(() =>
    this.schemes().length < 2
      ? []
      : [
          multiFilter<Scheme | 'all'>(
            'Type',
            [{ label: 'All types', value: 'all' }, ...this.schemes()],
            this.picked(),
            (values) => this.chosenSchemes.set(values.filter((value) => value !== 'all')),
          ),
        ],
  );
  private readonly filtered = computed(() =>
    this.allTypes() ? this.rows() : this.rows().filter((row) => this.picked().includes(row.scheme)),
  );
  protected readonly visible = computed(() => sortRows(this.filtered(), this.sort()));
  /** Column totals; null when a value in the column is missing, as a part sum would mislead. */
  protected readonly totals = computed(() => {
    const total = (key: Amount) =>
      this.filtered().reduce<number | null>((sum, row) => {
        const value = row[key];
        return sum === null || value === null ? null : sum + value;
      }, 0);
    return {
      count: this.filtered().length,
      initial: total('initial'),
      peak: total('peak'),
      closing: total('closing'),
      credited: total('credited'),
      proceeds: total('proceeds'),
    };
  });

  protected readonly tab = signal<'holdings' | 'issues'>('holdings');
  protected readonly columns: Column<HoldingRow>[] = [
    { key: 'symbol', header: 'Holding', type: 'custom', sortable: true },
    { key: 'acquiredOn', header: 'Acquired', type: 'date', footerType: 'custom', sortable: true },
    { key: 'initial', header: 'Initial value', type: 'money', sortable: true },
    { key: 'peak', header: 'Peak value', type: 'money', sortable: true },
    { key: 'closing', header: 'Closing balance', type: 'money', sortable: true },
    { key: 'credited', header: 'Dividends', type: 'money', sortable: true },
    { key: 'proceeds', header: 'Sale proceeds', type: 'money', sortable: true },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true, cellClass: 'w-px' },
  ];

  protected readonly dialog = new DialogForm<DetailsForm>('Company details');
  protected readonly editing = signal<FaEntity | null>(null);
  protected readonly fields = computed(() => {
    const entity = this.editing();
    const nameless = entity?.ref.kind === 'employer';
    return DETAIL_FIELDS.filter((field) => field.key !== 'name' || !nameless).map((field) => ({
      ...field,
      placeholder: entity?.defaulted.includes(field.key) ? (entity.details[field.key] ?? '') : '',
    }));
  });
  /** Empty fields that have a default to accept. */
  private readonly unaccepted = computed(() =>
    this.fields().filter((field) => field.placeholder && !this.dialog.form()[field.key]?.trim()),
  );
  protected readonly canUseDefaults = computed(() => this.unaccepted().length > 0);
  protected readonly accepting = signal(false);
  protected readonly acceptError = signal<string | null>(null);
  protected readonly confirming = signal(false);

  constructor() {
    effect(() => {
      this.refresher.tick();
      void this.refresher.track(Promise.all([this.service.load(), this.equity.load()]));
    });
    effect(() => {
      this.refresher.tick();
      const year = this.year();
      if (year !== null) void untracked(() => this.service.loadPrices(year));
    });
  }

  ngOnInit(): void {
    void this.trigger.load();
  }

  protected retry(): void {
    this.refresher.refresh();
  }

  protected step(by: 1 | -1): void {
    const year = this.year();
    if (year !== null) this.chosenYear.set(year + by);
  }

  protected selectTab(value: string | number | undefined): void {
    if (value === 'holdings' || value === 'issues') this.tab.set(value);
  }

  protected issuePage(issue: FaIssue): string | null {
    switch (issue.fix) {
      case 'stocks':
        return '/stocks/us';
      case 'rsu-esop':
      case 'espp':
      case 'dividends':
        return `/${issue.fix}`;
      default:
        return null;
    }
  }

  protected fetch(): void {
    void this.trigger.run(JOB);
  }

  /** Accepts the default country, address and ZIP code of every company the year lists. */
  protected async acceptAllDefaults(): Promise<void> {
    if (this.accepting()) return;
    const entities = [...new Set(this.rows().map((row) => row.entity))].filter(usesDefaults);
    this.accepting.set(true);
    this.acceptError.set(null);
    try {
      const errors = await Promise.all(
        entities.map((entity) => this.service.saveDetails(entity.ref, acceptDefaults(entity))),
      );
      // Also after a failure: some of the companies may have been saved.
      await this.reloadDetails();
      const error = errors.find((message) => message !== null) ?? null;
      this.acceptError.set(error);
      if (!error) this.notifications.show('Default company details accepted');
    } catch {
      this.acceptError.set(`Could not accept the defaults. ${retryAdvice()}`);
    } finally {
      this.accepting.set(false);
    }
  }

  private async reloadDetails(): Promise<void> {
    await Promise.all([this.service.load(), this.equity.load()]);
  }

  /** Fills the empty fields with their defaults, to review and save. */
  protected useDefaults(): void {
    for (const field of this.unaccepted()) this.dialog.set(field.key, field.placeholder);
  }

  /** Shows what was entered; defaults stay placeholders, so saving does not confirm them. */
  protected edit(entity: FaEntity): void {
    this.editing.set(entity);
    const entered = (field: FaField) =>
      entity.defaulted.includes(field) ? '' : (entity.details[field] ?? '');
    this.dialog.show({
      name: entered('name'),
      country_name: entered('country_name'),
      country_code: entered('country_code'),
      address: entered('address'),
      zip_code: entered('zip_code'),
      entity_nature: entered('entity_nature'),
    });
  }

  protected editIssue(issue: FaIssue): void {
    const ref = issue.ref;
    const row = this.rows().find((r) => r.entity.ref === ref);
    if (row) this.edit(row.entity);
  }

  protected save(): void {
    const entity = this.editing();
    if (!entity) return;
    void this.dialog.submit(
      (form) => ({
        errors: {},
        value: Object.fromEntries(
          Object.entries(form).map(([field, text]) => [field, text.trim() || null]),
        ) as unknown as FaDetails,
      }),
      async (details) => {
        const error = await this.service.saveDetails(entity.ref, details);
        if (error) return error;
        await this.reloadDetails();
        return null;
      },
    );
  }

  /** Asks first when the file would have empty cells or leave a holding out. */
  protected download(): void {
    if (this.rows().some((row) => row.incomplete) || this.missing()) this.confirming.set(true);
    else this.saveCsv();
  }
  protected readonly missing = computed(
    () => this.issues().filter((issue) => issue.level === 'missing').length,
  );

  protected saveCsv(): void {
    this.confirming.set(false);
    const year = this.year();
    const portfolio = this.portfolio();
    if (year === null || !portfolio) return;
    downloadText(faFilename(year, portfolio.name), faCsv(this.rows()), 'text/csv;charset=utf-8');
  }
}
