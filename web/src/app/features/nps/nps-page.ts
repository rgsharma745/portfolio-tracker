import { ActionMenu } from '../../shared/ui/action-menu';
import { ListFilters, listFilter } from '../../shared/ui/list-filters';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { TabsModule } from '@openng/optimus-ui/tabs';
import { SelectButtonModule } from '@openng/optimus-ui/selectbutton';
import { TagModule } from '@openng/optimus-ui/tag';
import { fyLabel, fyStart, localIsoDate } from '../../core/calc/common';
import { navQuotes } from '../../core/calc/mf';
import {
  NPS_SCHEME_CLASSES,
  NpsAccountSummary,
  NpsContributor,
  NpsSchemeClass,
  NpsYearRow,
  isNpsSchemeClass,
  npsAccountKey,
  npsByAccount,
  npsByFinancialYear,
  npsMixIn,
  npsTotals,
  valueNpsHolding,
} from '../../core/calc/nps';
import { NpsContribution, NpsHolding, NpsService } from '../../core/data/nps.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { formatMoney, formatPercent } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { Sort, sortRows } from '../../shared/format/sort';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { AllocationBar, AllocationSlice } from '../../shared/ui/allocation-bar';
import {
  CardTemplate,
  CellTemplate,
  Column,
  DataTable,
  FooterTemplate,
} from '../../shared/ui/data-table';
import { DateInput } from '../../shared/ui/date-input';
import { DialogForm } from '../../shared/ui/dialog-form';
import { EditDialog } from '../../shared/ui/edit-dialog';
import { editFromLink } from '../../shared/ui/edit-from-link';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { MoneyPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { StatCard } from '../../shared/ui/stat-card';
import {
  ACCOUNT_NAME_MAX,
  ContributionForm,
  SCHEME_NAME_MAX,
  SchemeForm,
  UnitsErrors,
  UnitsForm,
  contributionFormFrom,
  emptyContributionForm,
  emptySchemeForm,
  schemeClassLabel,
  schemeFormFrom,
  unitsFormFrom,
  validateContributionForm,
  validateSchemeForm,
  validateUnitsForm,
} from './nps-form';
import { SuggestInput } from '../../shared/ui/suggest-input';

export interface SchemeRow {
  id: string;
  holding: NpsHolding;
  name: string;
  schemeClass: string;
  account: string;
  portfolio: string;
  units: number;
  nav: number | null;
  navDate: string | null;
  stale: boolean;
  value: number | null;
  dayChange: number | null;
}

export interface ContributionRow {
  id: string;
  contribution: NpsContribution;
  /** `YYYY-MM-DD`, also the default sort key. */
  date: string;
  dateLabel: string;
  account: string;
  accountKey: string;
  portfolio: string;
  contributor: NpsContributor;
  fy: number;
  amount: number;
}

export interface AccountView extends NpsAccountSummary {
  portfolio: string;
  slices: AllocationSlice[];
}

/** "+12.34%" (a yearly rate), or a dash when there is no XIRR. */
export function xirrText(rate: number | null): string {
  return rate === null ? '—' : formatPercent(rate * 100);
}

const ALL = '';
const CONTRIBUTOR_LABEL: Record<NpsContributor, string> = { self: 'Self', employer: 'Employer' };

/** National Pension System: value, XIRR, schemes, contributions per financial year. */
@Component({
  selector: 'app-nps-page',
  imports: [
    ActionMenu,
    ListFilters,
    SuggestInput,
    FormsModule,
    ButtonModule,
    InputTextModule,
    SelectModule,
    TabsModule,
    SelectButtonModule,
    TagModule,
    AllocationBar,
    CardTemplate,
    CellTemplate,
    DataTable,
    FooterTemplate,
    DateInput,
    EditDialog,
    EmptyState,
    ErrorState,
    ListSkeleton,
    MoneyPipe,

    PlColorDirective,
    StatCard,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './nps-page.html',
  styleUrl: './nps-page.scss',
})
export class NpsPage {
  protected readonly tab = signal<'schemes' | 'years' | 'contributions'>('schemes');
  /** Returning to the years drops the filters a year click set. */
  protected selectTab(value: string | number | undefined): void {
    if (value === 'years') this.clearFilters();
    if (value === 'schemes' || value === 'years' || value === 'contributions') this.tab.set(value);
  }
  /** Opens every contribution of one financial year, so the list adds up to the row clicked. */
  protected showYear(fy: number): void {
    this.clearFilters();
    this.fyFilter.set(fy);
    this.tab.set('contributions');
  }
  protected readonly listFilters = computed(() => [
    listFilter('Account', this.accountOptions(), this.selectedAccount() ?? ALL, (v) =>
      this.accountFilter.set(v),
    ),
    ...(this.tab() === 'contributions'
      ? [
          listFilter('Contributor', this.contributorOptions, this.contributorFilter(), (v) =>
            this.contributorFilter.set(v),
          ),
          listFilter('Financial year', this.fyOptions(), this.fyFilter(), (v) =>
            this.fyFilter.set(v),
          ),
        ]
      : []),
  ]);

  protected readonly nps = inject(NpsService);
  protected readonly portfolios = inject(PortfolioService);
  protected readonly bp = inject(BreakpointService);
  protected readonly accountMax = ACCOUNT_NAME_MAX;
  protected readonly schemeNameMax = SCHEME_NAME_MAX;
  protected readonly classOrder = NPS_SCHEME_CLASSES;
  private readonly today = localIsoDate();

  protected readonly contributionDialog = new DialogForm<ContributionForm>('NPS contribution');
  protected readonly schemeDialog = new DialogForm<SchemeForm>('NPS scheme');
  protected readonly unitsDialog = new DialogForm<UnitsForm>('NPS units');

  protected readonly creatingAccount = signal(false);
  protected readonly allAccounts = ALL;
  protected readonly accountFilter = signal(ALL);
  protected readonly fyFilter = signal<number | null>(null);
  protected readonly contributorFilter = signal<NpsContributor | null>(null);
  protected readonly sort = signal<Sort>({ key: 'date', order: -1 });
  protected readonly schemeSort = signal<Sort>({ key: 'value', order: -1 });

  protected readonly showPortfolio = computed(() => this.portfolios.scopeIds().length > 1);
  private readonly names = computed(
    () => new Map(this.portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  private readonly navs = computed(() => navQuotes(this.nps.navs()));
  private readonly scopedHoldings = computed(() => {
    const ids = new Set(this.portfolios.scopeIds());
    return this.nps.holdings().filter((h) => ids.has(h.portfolio_id));
  });
  private readonly scopedContributions = computed(() => {
    const ids = new Set(this.portfolios.scopeIds());
    return this.nps.contributions().filter((c) => ids.has(c.portfolio_id));
  });
  protected readonly isEmpty = computed(
    () => this.scopedHoldings().length === 0 && this.scopedContributions().length === 0,
  );

  protected readonly totals = computed(() =>
    npsTotals(
      this.nps.holdings(),
      this.nps.contributions(),
      this.navs(),
      this.portfolios.scopeIds(),
      this.today,
      this.selectedAccount(),
    ),
  );
  /** The split over several accounts; a single account's statement already shows its own. */
  protected readonly investedNote = computed(() =>
    this.visibleAccounts().length > 1
      ? `Self ${formatMoney(this.totals().self)} · Employer ${formatMoney(this.totals().employer)}`
      : '',
  );
  protected readonly precomputedXirr = computed(() => {
    if (this.selectedAccount() !== null) return this.visibleAccounts()[0]?.xirr ?? null;
    const scope = this.portfolios.scope();
    const rows = this.nps.xirrRows();
    const match =
      scope === null
        ? rows.find((r) => r.scope === 'all')
        : rows.find((r) => r.scope === 'portfolio' && r.portfolio_id === scope);
    return match?.xirr ?? null;
  });
  protected readonly xirrLabel = computed(() => xirrText(this.precomputedXirr()));
  protected readonly xirrNote = computed(() => {
    if (this.totals().unpriced > 0) return 'Needs a NAV for every scheme';
    if (this.precomputedXirr() === null) return 'Needs NAV refresh after contributions';
    return '';
  });
  /** Flags an incomplete value; the NAV dates are in the schemes list. */
  protected readonly navNote = computed(() => {
    const unpriced = this.totals().unpriced;
    if (!unpriced) return '';
    return `${unpriced} ${unpriced === 1 ? 'scheme has' : 'schemes have'} no NAV`;
  });
  protected readonly mix = computed<AllocationSlice[]>(() =>
    npsMixIn(this.accountHoldings(), this.navs(), this.portfolios.scopeIds(), this.today).map(
      (m) => ({
        key: m.schemeClass,
        label: `${m.schemeClass} · ${m.label}`,
        value: m.value,
        share: m.percent,
      }),
    ),
  );

  protected readonly accounts = computed<AccountView[]>(() => {
    const accountXirr = new Map<string, number | null>();
    for (const r of this.nps.xirrRows()) {
      if (r.scope === 'account' && r.portfolio_id && r.account) {
        accountXirr.set(`${r.portfolio_id}\u0000${r.account}`, r.xirr);
      }
    }
    return npsByAccount(
      this.nps.holdings(),
      this.nps.contributions(),
      this.navs(),
      this.portfolios.scopeIds(),
      this.today,
    ).map((a) => ({
      ...a,
      xirr: accountXirr.get(a.key) ?? null,
      portfolio: this.names().get(a.portfolioId) ?? '',
      slices: a.mix.map((m) => ({
        key: m.schemeClass,
        label: `${m.schemeClass} · ${m.label}`,
        value: m.value,
        share: m.percent,
      })),
    }));
  });
  /** The selected account, if it is still in scope (switching portfolio can drop it). */
  protected readonly selectedAccount = computed(() => {
    const key = this.accountFilter();
    return this.accounts().some((a) => a.key === key) ? key : null;
  });
  protected readonly visibleAccounts = computed(() => {
    const account = this.selectedAccount();
    return this.accounts().filter((a) => account === null || a.key === account);
  });

  private readonly accountHoldings = computed(() => {
    const account = this.selectedAccount();
    return this.scopedHoldings().filter(
      (holding) => account === null || npsAccountKey(holding) === account,
    );
  });

  protected readonly schemes = computed<SchemeRow[]>(() =>
    this.accountHoldings().map((h) => {
      const v = valueNpsHolding(h, this.navs(), this.today);
      return {
        id: h.id,
        holding: h,
        name: h.scheme_name,
        schemeClass: h.scheme_class,
        account: h.account,
        portfolio: this.names().get(h.portfolio_id) ?? '',
        units: h.units,
        nav: v.nav,
        navDate: v.navDate,
        stale: v.stale,
        value: v.value,
        dayChange: v.dayChange,
      };
    }),
  );
  protected readonly sortedSchemes = computed(() => sortRows(this.schemes(), this.schemeSort()));
  protected readonly schemeFooter = computed(() => ({
    value: this.totals().value,
    dayChange: this.totals().dayChange,
  }));

  protected readonly years = computed(() =>
    npsByFinancialYear(
      this.nps.contributions(),
      this.portfolios.scopeIds(),
      this.selectedAccount(),
    ),
  );
  protected readonly yearTotals = computed(() =>
    this.years().reduce(
      (t, y) => ({
        self: t.self + y.self,
        employer: t.employer + y.employer,
        total: t.total + y.total,
      }),
      { self: 0, employer: 0, total: 0 },
    ),
  );

  protected readonly rows = computed<ContributionRow[]>(() =>
    this.scopedContributions().map((c) => ({
      id: c.id,
      contribution: c,
      date: c.contribution_date,
      dateLabel: formatDate(c.contribution_date),
      account: c.account,
      accountKey: npsAccountKey(c),
      portfolio: this.names().get(c.portfolio_id) ?? '',
      contributor: c.contributor === 'employer' ? 'employer' : 'self',
      fy: fyStart(c.contribution_date),
      amount: c.amount,
    })),
  );
  protected readonly visible = computed(() => {
    const account = this.selectedAccount();
    return sortRows(
      this.rows().filter(
        (r) =>
          (account === null || r.accountKey === account) &&
          (this.fyFilter() === null || r.fy === this.fyFilter()) &&
          (this.contributorFilter() === null || r.contributor === this.contributorFilter()),
      ),
      this.sort(),
    );
  });
  protected readonly footer = computed(() => ({
    amount: this.visible().reduce((s, r) => s + r.amount, 0),
  }));

  protected readonly accountOptions = computed(() => [
    { label: 'All accounts', value: ALL },
    ...this.accounts().map((a) => ({
      label: this.showPortfolio() ? `${a.account} (${a.portfolio})` : a.account,
      value: a.key,
    })),
  ]);
  protected readonly fyOptions = computed(() => [
    { label: 'All years', value: null },
    ...[...new Set(this.rows().map((r) => r.fy))]
      .sort((a, b) => b - a)
      .map((fy) => ({ label: fyLabel(fy), value: fy })),
  ]);
  protected readonly contributorOptions: { label: string; value: NpsContributor | null }[] = [
    { label: 'Self and employer', value: null },
    { label: 'Self', value: 'self' },
    { label: 'Employer', value: 'employer' },
  ];
  protected readonly contributorChoices = [
    { label: 'Self', value: 'self' },
    { label: 'Employer', value: 'employer' },
  ];
  protected readonly classOptions = NPS_SCHEME_CLASSES.map((c) => ({
    label: schemeClassLabel(c),
    value: c,
  }));
  /** Account names already used, offered as suggestions in the dialogs. */
  protected readonly knownAccounts = computed(() =>
    [
      ...new Set([
        ...this.nps.holdings().map((h) => h.account),
        ...this.nps.contributions().map((c) => c.account),
      ]),
    ].sort((a, b) => a.localeCompare(b)),
  );
  protected readonly portfolioOptions = computed(() =>
    this.portfolios.active().map((p) => ({ label: p.name, value: p.id })),
  );

  protected readonly schemeColumns: Column<SchemeRow>[] = [
    { key: 'name', header: 'Scheme', type: 'custom', sortable: true },
    { key: 'units', header: 'Units', type: 'units' },
    { key: 'nav', header: 'NAV', type: 'custom', sortable: true, alignEnd: true },
    { key: 'value', header: 'Value', type: 'money' },
    { key: 'dayChange', header: '1 Day Change', type: 'pl' },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ];
  protected readonly yearColumns: Column<NpsYearRow>[] = [
    { key: 'label', header: 'Financial year', type: 'custom', sortable: false },
    { key: 'self', header: 'Self', type: 'money', sortable: false },
    { key: 'employer', header: 'Employer', type: 'money', sortable: false },
    { key: 'total', header: 'Total', type: 'money', sortable: false },
    { key: 'cumulative', header: 'Contributed to date', type: 'money', sortable: false },
  ];
  /** The year rows' figures on phones, in column order. */
  protected readonly yearFigures = [
    { key: 'self', name: 'Self' },
    { key: 'employer', name: 'Employer' },
    { key: 'total', name: 'Total' },
    { key: 'cumulative', name: 'To date' },
  ] as const;
  /** With one account in view its name is in the account panel, not on every contribution. */
  protected readonly showAccount = computed(() => this.visibleAccounts().length > 1);
  protected readonly columns = computed(() =>
    this.contributionColumns.filter((c) => c.key !== 'account' || this.showAccount()),
  );
  private readonly contributionColumns: Column<ContributionRow>[] = [
    { key: 'date', header: 'Date', type: 'custom', sortable: true },
    { key: 'account', header: 'Account', type: 'custom', sortable: true },
    { key: 'contributor', header: 'By', type: 'custom', sortable: true },
    { key: 'amount', header: 'Amount', type: 'money' },
    { key: 'actions', header: 'Actions', type: 'custom', hiddenHeader: true },
  ];

  protected readonly contributionTitle = computed(() => {
    if (this.contributionDialog.isEdit()) return 'Edit contribution';
    return this.contributionDialog.form().contributor === 'employer'
      ? 'Add employer contribution'
      : 'Add contribution';
  });
  /** "Counts for FY 2025–26" under the date. */
  protected readonly dateHint = computed(() => {
    const date = this.contributionDialog.form().date;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `Counts for ${fyLabel(fyStart(date))}.` : '';
  });
  protected readonly unitsErrors = computed(() => this.unitsDialog.errors() as UnitsErrors);

  private defaultPortfolio(): string {
    return this.portfolios.scope() ?? this.portfolios.active()[0]?.id ?? '';
  }

  private onlyAccount(): AccountView | null {
    return this.visibleAccounts().length === 1 ? this.visibleAccounts()[0] : null;
  }

  protected contributorName(c: string): string {
    return CONTRIBUTOR_LABEL[c === 'employer' ? 'employer' : 'self'];
  }

  protected xirr(rate: number | null): string {
    return xirrText(rate);
  }

  protected classLabel(c: string): string {
    return isNpsSchemeClass(c) ? `Scheme ${c}` : c;
  }

  /** The scheme class's color in the allocation bar. */
  protected classColor(c: string): string {
    const index = NPS_SCHEME_CLASSES.findIndex((known) => known === c);
    return `var(--app-series-${Math.max(index, 0) + 1})`;
  }

  protected staleTitle(row: SchemeRow): string {
    return `NAV from ${formatDate(row.navDate)}: older than 4 days`;
  }

  protected units(value: number | null): string {
    return formatUnits(value);
  }

  protected date(iso: string | null): string {
    return formatDate(iso);
  }

  private holdingsOf(a: AccountView): NpsHolding[] {
    return this.nps.holdings().filter((h) => npsAccountKey(h) === a.key);
  }

  // ---- Contributions ----

  protected addContribution(contributor: NpsContributor = 'self'): void {
    const only = this.onlyAccount();
    this.contributionDialog.show(
      emptyContributionForm(
        only?.portfolioId ?? this.defaultPortfolio(),
        only?.account ?? '',
        this.today,
        contributor,
      ),
    );
  }

  protected editContribution(row: ContributionRow): void {
    this.contributionDialog.show(contributionFormFrom(row.contribution), row.id);
  }

  protected saveContribution(): void {
    void this.contributionDialog.submit(validateContributionForm, (value, id) =>
      this.nps.saveContribution(value, id ?? undefined),
    );
  }

  protected removeContribution(): void {
    const id = this.contributionDialog.editingId();
    if (id) void this.contributionDialog.remove(() => this.nps.removeContribution(id));
  }

  // ---- Schemes ----

  protected readonly schemeTitle = computed(() => {
    if (this.schemeDialog.isEdit()) return 'Edit scheme';
    return this.creatingAccount() ? 'Add NPS account' : 'Add scheme';
  });

  protected addAccount(): void {
    this.creatingAccount.set(true);
    this.schemeDialog.show(emptySchemeForm(this.defaultPortfolio(), '', 'E', this.today));
  }

  /** A new scheme row, for the first class the account does not hold yet. */
  constructor() {
    editFromLink((id) => {
      const holding = this.nps.holdings().find((h) => h.id === id);
      if (!holding) return null;
      return () => {
        this.creatingAccount.set(false);
        this.schemeDialog.show(schemeFormFrom(holding), id);
      };
    });
  }

  protected addScheme(a: AccountView): void {
    this.creatingAccount.set(false);
    const held = new Set(this.holdingsOf(a).map((h) => h.scheme_class));
    const next: NpsSchemeClass = NPS_SCHEME_CLASSES.find((c) => !held.has(c)) ?? 'E';
    this.schemeDialog.show(emptySchemeForm(a.portfolioId, a.account, next, this.today));
  }

  protected editScheme(row: SchemeRow): void {
    this.creatingAccount.set(false);
    this.schemeDialog.show(schemeFormFrom(row.holding), row.id);
  }

  protected saveScheme(): void {
    const creating = this.creatingAccount();
    void this.schemeDialog.submit(validateSchemeForm, async (value, id) => {
      const key = npsAccountKey(value);
      if (
        creating &&
        (this.nps.holdings().some((h) => npsAccountKey(h) === key) ||
          this.nps.contributions().some((c) => npsAccountKey(c) === key))
      ) {
        return 'This NPS account already exists in the selected portfolio.';
      }
      const error = await this.nps.saveHolding(value, id ?? undefined);
      if (!error && creating) this.accountFilter.set(key);
      return error;
    });
  }

  protected removeScheme(): void {
    const id = this.schemeDialog.editingId();
    if (id) void this.schemeDialog.remove(() => this.nps.removeHolding(id));
  }

  // ---- Update units ----

  protected updateUnits(a: AccountView): void {
    this.unitsDialog.show(unitsFormFrom(this.holdingsOf(a), this.today));
  }

  protected setLineUnits(id: string, units: string): void {
    this.unitsDialog.form.update((f) => ({
      ...f,
      lines: f.lines.map((l) => (l.id === id ? { ...l, units } : l)),
    }));
  }

  protected saveUnits(): void {
    void this.unitsDialog.submit(validateUnitsForm, (value) =>
      this.nps.updateUnits(value.updates, value.asOf),
    );
  }

  protected clearFilters(): void {
    this.fyFilter.set(null);
    this.contributorFilter.set(null);
  }
}
